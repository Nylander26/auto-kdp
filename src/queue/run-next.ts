/**
 * Weekly generation runner (GitHub Action .github/workflows/generar-libro-semanal.yml).
 *
 * Picks the next book from queue/books.yaml, runs plan → generate → validate
 * (→ assemble when every page is approved), stages a review artifact and
 * marks the queue entry generated. It NEVER uploads anything to KDP: Amazon
 * blocks AI agents and publishing stays manual after human review.
 *
 * Manual overrides (workflow_dispatch inputs, passed as env to avoid shell
 * interpolation): INPUT_PRESET / INPUT_THEME / INPUT_VOLUME / INPUT_CHARACTER.
 * An override run is ad-hoc: it does not touch the queue.
 *
 * INPUT_PAGES (e.g. 5) is a test run: it generates only that many designs
 * (preset/theme borrowed from the next pending entry when no preset is
 * given) and is ALWAYS ad-hoc — it never marks the queue nor commits
 * queue/books.yaml, so the scheduled run still generates the full book.
 *
 * Uso local: pnpm queue:run [--manual] [--today YYYY-MM-DD]
 *             [--queue queue/books.yaml] [--staging artifact-staging]
 */
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { getFlag, hasFlag, isMain, slugify } from "../lib/args.js";
import {
  loadQueue,
  markGeneratedInFile,
  parsePagesInput,
  planRun,
  todayInMadrid,
  type QueueEntry,
} from "../lib/queue.js";

interface RunSummary {
  queueId: string;
  adHoc: boolean;
  testRun?: boolean;
  requestedPages?: number;
  preset: string;
  theme?: string;
  volume?: number;
  bookId?: string;
  title?: string;
  plannedPages?: number;
  approved?: number;
  pendingReview?: number;
  rejected?: number;
  missing?: number;
  assembled: boolean;
  assembleError?: string;
  budget?: string;
  error?: string;
  generatedAt: string;
  doubtfulPages: { id: string; index: number; subject: string; status: string; score?: number; notes: string[] }[];
}

function setOutput(name: string, value: string): void {
  const file = process.env["GITHUB_OUTPUT"];
  if (file) appendFileSync(file, `${name}=${value}\n`);
}

function writeSummary(staging: string, summary: RunSummary, markdown: string): void {
  mkdirSync(staging, { recursive: true });
  writeFileSync(join(staging, "summary.json"), JSON.stringify(summary, null, 2));
  writeFileSync(join(staging, "summary.md"), markdown);
  const stepSummary = process.env["GITHUB_STEP_SUMMARY"];
  if (stepSummary) appendFileSync(stepSummary, markdown + "\n");
}

function summaryMarkdown(s: RunSummary): string {
  const lines: string[] = [
    `# ${s.title ?? s.queueId}`,
    "",
    `- Cola: \`${s.queueId}\`${s.adHoc ? " (manual ad-hoc, la cola no se tocó)" : ""}`,
    ...(s.testRun
      ? [`- 🧪 PRUEBA con ${s.requestedPages} diseños: no es el libro completo ni se marcó la cola; la ejecución programada generará el libro entero.`]
      : []),
    `- Preset: \`${s.preset}\`${s.theme ? ` · tema: ${s.theme}` : ""}${s.volume ? ` · volumen ${s.volume}` : ""}`,
    `- Generado: ${s.generatedAt}`,
  ];
  if (s.bookId) lines.push(`- Book id: \`${s.bookId}\``);
  if (s.plannedPages !== undefined) {
    lines.push(
      `- Páginas: ${s.approved ?? 0}/${s.plannedPages} aprobadas · ${s.pendingReview ?? 0} a revisión · ` +
        `${s.rejected ?? 0} rechazadas · ${s.missing ?? 0} sin generar`
    );
  }
  lines.push(
    s.assembled
      ? "- ✅ Ensamblado: `interior.pdf`, `cover.pdf` y `listing.json` están en el artefacto."
      : "- ⏸ Sin ensamblar: faltan páginas aprobadas (o falló el ensamblado). Revisa las dudosas antes de subir nada a KDP."
  );
  if (s.assembleError) lines.push(`- Error de ensamblado: ${s.assembleError}`);
  if (s.budget) lines.push(`- ${s.budget}`);
  if (s.error) lines.push(`- ❌ Error: ${s.error}`);
  if (s.doubtfulPages.length > 0) {
    lines.push("", "## Páginas dudosas / no aprobadas", "");
    for (const p of s.doubtfulPages) {
      lines.push(
        `- \`${p.id}\` (pág. ${p.index}, ${p.status}${p.score !== undefined ? `, ${p.score.toFixed(1)}/10` : ""}): ${p.subject}` +
          (p.notes.length > 0 ? ` — ${p.notes.join("; ")}` : "")
      );
    }
  }
  if (s.testRun) {
    lines.push(
      "",
      "## Siguiente paso (prueba)",
      "",
      "Esto era solo una prueba de tubería: descarga el artefacto, comprueba que las páginas y la portada salen bien y no subas nada a KDP. La cola quedó intacta y la ejecución programada generará el libro completo.",
      ""
    );
  } else {
    lines.push(
      "",
      "## Siguiente paso (manual)",
      "",
      "1. Descarga el artefacto de esta ejecución y revisa las páginas (anatomía, texto escondido, detalle fino, personaje consistente).",
      "2. Si hay dudosas: descomprime `book/` en `output/books/<book-id>/` en local, `pnpm review --book <book-id>` y luego `pnpm assemble --book <book-id>`.",
      "3. Sube `interior.pdf` + `cover.pdf` a KDP a mano siguiendo `listing.json` (declarar contenido generado por IA). La Action no sube nada a KDP.",
      ""
    );
  }
  return lines.join("\n");
}

/** Copies the reviewable book output into the artifact staging dir. */
function stageBook(staging: string, bookId: string): void {
  const src = join("output", "books", bookId);
  if (!existsSync(src)) return;
  const dst = join(staging, "book");
  mkdirSync(dst, { recursive: true });
  if (existsSync(join(src, "book.json"))) cpSync(join(src, "book.json"), join(dst, "book.json"));
  if (existsSync(join(src, "cover"))) cpSync(join(src, "cover"), join(dst, "cover"), { recursive: true });
  const pagesSrc = join(src, "pages");
  if (existsSync(pagesSrc)) {
    for (const dir of readdirSync(pagesSrc)) {
      const pageDst = join(dst, "pages", dir);
      mkdirSync(pageDst, { recursive: true });
      for (const file of ["page.json", "print.png"]) {
        const from = join(pagesSrc, dir, file);
        if (existsSync(from)) cpSync(from, join(pageDst, file));
      }
      // pages/*/raw.png stays out: print.png is what gets reviewed/assembled
      // and raw art would roughly double the artifact size.
    }
  }
  const kdpSrc = join(src, "kdp");
  if (existsSync(kdpSrc)) {
    cpSync(kdpSrc, join(dst, "kdp"), { recursive: true });
    // Also at the artifact root, so the upload package is one click away.
    for (const file of ["interior.pdf", "cover.pdf", "listing.json"]) {
      const from = join(kdpSrc, file);
      if (existsSync(from)) cpSync(from, join(staging, file));
    }
  }
}

function adHocEntry(): QueueEntry | undefined {
  const preset = process.env["INPUT_PRESET"]?.trim();
  if (!preset) return undefined;
  const theme = process.env["INPUT_THEME"]?.trim() || undefined;
  const character = process.env["INPUT_CHARACTER"]?.trim() || undefined;
  const volumeRaw = process.env["INPUT_VOLUME"]?.trim();
  const volume = volumeRaw ? parseInt(volumeRaw, 10) : undefined;
  if (volumeRaw && (!volume || Number.isNaN(volume))) throw new Error(`volume debe ser un entero, no "${volumeRaw}"`);
  return {
    id: `manual-${slugify([preset, theme ?? "", volume ? `vol-${volume}` : ""].join("-"))}`,
    preset,
    ...(theme ? { theme } : {}),
    ...(character ? { character } : {}),
    ...(volume
      ? { volume, series: "Simple Joys — Large Print Coloring for Seniors" }
      : {}),
    target_date: todayInMadrid(),
    status: "pending",
  };
}

async function main(): Promise<void> {
  const queuePath = getFlag("queue") ?? join("queue", "books.yaml");
  const staging = getFlag("staging") ?? "artifact-staging";
  const today = getFlag("today") ?? todayInMadrid();
  const manual = hasFlag("manual") || process.env["GITHUB_EVENT_NAME"] === "workflow_dispatch";

  // Validate pages before anything else: a bad value must fail without
  // spending API or touching the queue.
  const pages = parsePagesInput(process.env["INPUT_PAGES"]);

  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });

  const override = adHocEntry();
  const plan = planRun(loadQueue(queuePath), today, manual, override, pages);
  const entry = plan.entry;

  if (!entry) {
    const msg = `📭 Cola KDP: ningún libro pendiente con fecha <= ${today}. Nada que generar (sin gasto de API).`;
    console.log(msg);
    writeFileSync(join(staging, "summary.md"), `# Cola KDP\n\n${msg}\n`);
    const stepSummary = process.env["GITHUB_STEP_SUMMARY"];
    if (stepSummary) appendFileSync(stepSummary, `## Cola KDP\n\n${msg}\n`);
    setOutput("has_book", "false");
    return;
  }

  const artifactName = `kdp-${today}-${entry.id}${plan.testRun ? `-prueba-${pages}-disenos` : ""}`;
  setOutput("has_book", "true");
  setOutput("artifact_name", artifactName);
  setOutput("queue_id", entry.id);

  const summary: RunSummary = {
    queueId: entry.id,
    adHoc: plan.adHoc,
    ...(plan.testRun && pages !== undefined ? { testRun: true, requestedPages: pages } : {}),
    preset: entry.preset,
    ...(entry.theme ? { theme: entry.theme } : {}),
    ...(entry.volume ? { volume: entry.volume } : {}),
    assembled: false,
    generatedAt: new Date().toISOString(),
    doubtfulPages: [],
  };

  let bookId: string | undefined;
  try {
    if (!process.env["GEMINI_API_KEY"]?.trim()) {
      throw new Error(
        "Falta el secret GEMINI_API_KEY. Añádelo en Settings → Secrets and variables → Actions (nombre exacto: GEMINI_API_KEY) y relanza."
      );
    }
    // Dynamic imports: planner/generator/validator pull in env validation and
    // the Gemini client; selecting the next book must not require the key.
    const { planBook, printPlan } = await import("../planner/index.js");
    const { generateBook } = await import("../generator/index.js");
    const { validateBook } = await import("../validator/index.js");
    const { assembleBook } = await import("../assembler/index.js");
    const { currentPageBySlot, listPages, readBook } = await import("../lib/book-store.js");
    const { budgetReport } = await import("../lib/budget.js");

    console.log(
      plan.testRun
        ? `🧪 PRUEBA de ${pages} diseños sobre "${entry.id}" (${entry.preset}${entry.theme ? ` · ${entry.theme}` : ""}); la cola no se toca`
        : `📚 Generando "${entry.id}" (${entry.preset}${entry.theme ? ` · ${entry.theme}` : ""})`
    );
    const book = await planBook(entry.theme ?? entry.preset, {
      preset: entry.preset,
      ...(entry.theme ? { theme: entry.theme } : {}),
      ...(entry.character ? { character: entry.character } : {}),
      ...(entry.series && entry.volume ? { series: { name: entry.series, volume: entry.volume } } : {}),
      ...(pages !== undefined ? { pages } : {}),
      force: true,
    });
    bookId = book.id;
    summary.bookId = book.id;
    summary.title = book.title;
    summary.plannedPages = book.pages.length;
    printPlan(book);

    await generateBook(book.id);
    const validation = await validateBook(book.id);
    const generated = readBook(book.id); // cover is written to book.json during generation

    const slots = currentPageBySlot(listPages(book.id));
    const approved = [...slots.values()].filter((p) => p.status === "approved").length;
    summary.approved = approved;
    summary.pendingReview = validation.pendingReview;
    summary.rejected = [...slots.values()].filter((p) => p.status === "rejected").length;
    summary.missing = book.pages.length - slots.size;
    summary.doubtfulPages = [...slots.values()]
      .filter((p) => p.status !== "approved")
      .sort((a, b) => a.index - b.index)
      .map((p) => ({
        id: p.id,
        index: p.index,
        subject: p.subject,
        status: p.status,
        ...(p.validation ? { score: p.validation.scores.overall } : {}),
        notes: p.validation ? [...p.validation.reasons.blockers, ...p.validation.reasons.concerns] : [],
      }));
    summary.budget = budgetReport();

    if (approved === book.pages.length && generated.cover) {
      try {
        await assembleBook(book.id);
        summary.assembled = true;
      } catch (err) {
        summary.assembleError = err instanceof Error ? err.message : String(err);
      }
    } else if (!generated.cover) {
      summary.assembleError = "Falta la portada (la generación de portada falló); regenera con pnpm generate --regen-cover.";
    }

    stageBook(staging, book.id);

    // Generation+validation completed: mark the queue even if pages await
    // human review, otherwise next week would regenerate (and re-pay) it.
    // Ad-hoc and test runs (pages informed) never mark: plan.markQueue.
    if (plan.markQueue) {
      markGeneratedInFile(queuePath, entry.id, summary.generatedAt, book.id, summary.assembled);
      console.log(`✅ Cola actualizada: ${entry.id} → generated (ensamblado: ${summary.assembled ? "sí" : "no, pendiente de revisión"})`);
    }
    writeSummary(staging, summary, summaryMarkdown(summary));
    setOutput("book_id", book.id);
    setOutput("assembled", String(summary.assembled));

    if (summary.assembleError && approved === book.pages.length) {
      // Book exists and queue is marked, but the package failed: go red so
      // GitHub emails Wolfgang, without losing the artifact or the state.
      throw new Error(`Libro generado pero no ensamblado: ${summary.assembleError}`);
    }
  } catch (err) {
    summary.error = err instanceof Error ? err.message : String(err);
    if (bookId) {
      summary.bookId = bookId;
      try {
        stageBook(staging, bookId);
      } catch {
        // Partial staging must never mask the original error.
      }
    }
    writeSummary(staging, summary, summaryMarkdown(summary));
    console.error("Queue runner failed:", summary.error);
    process.exit(1);
  }
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error("Queue runner failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
