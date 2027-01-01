# auto-kdp

Pipeline que convierte un nicho en un libro de colorear listo para subir a Amazon KDP:

1. **plan** — Gemini define título, subtítulo, descripción, 7 keywords, categorías, una guía de estilo única y un tema por página.
2. **generate** — Nano Banana dibuja cada página como line art (3:4); `sharp` la pasa a blanco y negro puro a 300 DPI en el tamaño del libro. También genera la portada a color.
3. **validate** — chequeo de tinta sin API (página vacía / demasiado negro) + Gemini Vision (líneas, coloreable, tema, público). Las rechazadas se regeneran solas con las sugerencias del validador (tope configurable).
4. **review** — solo las dudosas pasan por revisión manual.
5. **assemble** — `interior.pdf` (portadilla, copyright, una ilustración por hoja con reverso en blanco), `cover.pdf` (contraportada + lomo + portada con el ancho exacto de KDP) y `listing.json` (metadatos, precio sugerido, regalía estimada, checklist).

La subida a KDP es manual (no hay API pública de publicación).

## Uso

```bash
pnpm install
cp .env.example .env        # GEMINI_API_KEY
pnpm pipeline --niche "cozy cats" --audience adults --pages 30
# o paso a paso:
pnpm plan --niche "cozy cats"
pnpm generate
pnpm validate
pnpm review
pnpm assemble
```

Salida en `output/books/{id}/kdp/`. Ajustes en `config.yaml` (seudónimo, tamaño, papel, umbrales del validador, precios, presupuesto).

Márgenes del arte: `book.margin_in` (0,5") en exterior/superior/inferior y
`book.gutter_margin_in` (0,75") en el lado del lomo. KDP solo exige 0,375" de
margen interior hasta 150 páginas, pero en la copia impresa el arte a 0,5" del
lomo se metía en la curva de encuadernación y quedaba cortado/difícil de
colorear; con 0,75" el área segura en 8.5x11 es 7,25" × 10" y el dibujo se
desplaza hacia el centro/exterior de la página.

## Antes de publicar

- Revisar cada página del PDF: la IA todavía se equivoca con manos, patas y texto escondido.
- Pasar el Print Previewer de KDP y pedir una copia de prueba del primer libro.
- Declarar el contenido generado por IA en la pestaña Content.
- Verificar el costo de impresión de KDP contra `config.yaml::pricing`.

## Próximos pasos

- Research automático de nichos en Amazon (autocompletado + BSR/reseñas vía Apify).
- Feedback con el informe de regalías de KDP para priorizar series que venden.

## Presets

Dos nichos reutilizables con audiencia, páginas, precio y metadatos fijos
(`src/lib/presets.ts`). **Precio 9,99 $ en todo** (por encima no; por debajo
la regalía cae del 60 % al 50 %):

```bash
# Serie de mayores en inglés (50 diseños, bold-easy), 1 volumen/semana
pnpm pipeline --preset seniors-large-print-en --theme "Flowers and Gardens" \
  --series "Simple Joys — Large Print Coloring for Seniors" --volume 1

# Volumen 2 de la serie: mismo preset + Gigi (test de personaje)
pnpm pipeline --preset seniors-large-print-en --character gigi \
  --series "Simple Joys — Large Print Coloring for Seniors" --volume 2

# Pascua infantil con Gigi (40 diseños, kids; enviar la semana del 1 de febrero)
pnpm pipeline --preset kids-easter-en
```

El preset fija título, subtítulo, 7 keywords, categorías, guía de estilo y
precio en `listing.json`; Gemini escribe la descripción, el concepto de
portada y los temas de página. `--niche` sigue funcionando para uso libre.
Ojo al límite de KDP: **2 títulos nuevos por formato y semana**.

## Personaje consistente (Gigi)

`src/lib/characters.ts` guarda la ficha de Gigi (el Yorkshire real): rasgos
fijos, accesorio, proporciones y cambios prohibidos. Se inyecta en el plan,
en cada página y en la portada, y el validador Vision puntúa
`characterConsistency` y rechaza páginas donde cambie de aspecto o de raza.
El ensamblador añade la página «Meet Gigi» tras el copyright; la foto real
(en grises) se pasa con `--character-photo <ruta>` o
`book.meet_character_photo` en `config.yaml`.

La ficha se cerró el 2027-01-01 con fotos reales de Gigi (de pie, perfil y
primer plano): orejas muy grandes erguidas y abiertas a los lados —su rasgo
más distintivo—, coronilla plateada con flequillo despeinado, cara y patas
doradas, lomo negro sólido y sin collar (no lleva en ninguna foto; un collar
de marca sería opcional y configurable) y cola muy corta, casi inexistente
(confirmado por Wolfgang el 2027-01-01: parece que no tuviese; en las
ilustraciones no debe salir cola larga ni enroscada visible). Las fotos NO
se suben a este repo público: la ruta de la foto de «Meet Gigi» va en
config local. La llamada de imagen actual es solo texto, así que la
consistencia depende de la ficha + el validador, no de imagen de referencia.

Guardrails en todos los prompts: nada de marcas/personajes con copyright y
nada de claims médicos (dementia/Alzheimer/therapy/memory/brain health) en
título, descripción ni keywords. En audiencia `bold-easy` el validador
bloquea solo texturas dominantes y páginas saturadas; unas pocas zonas
pequeñas bajan la nota pero no fuerzan (ni pagan) una regeneración.

Antes de validar, `postprocess/stray-lines.ts` borra gratis las líneas sueltas
de «borde de hoja» que a veces dibuja el modelo.

## Generación semanal automática (GitHub Action)

`.github/workflows/generar-libro-semanal.yml` genera **un libro por semana**
desde la cola versionada `queue/books.yaml` (los 8 volúmenes de Simple Joys
+ Pascua con Gigi insertado el 25 de enero para enviarlo la semana del
1 de febrero; por eso los volúmenes 4-8 van una semana más tarde que en el
plan original). Cron: **lunes 07:00 UTC** = 08:00 en Madrid en invierno,
09:00 en verano. También se puede lanzar a mano (ver abajo).

Qué hace en cada ejecución:

1. Instala dependencias y pasa typecheck + tests **antes** de gastar API.
2. Elige el primer libro `pending` cuya `target_date` ya llegó. Si no hay
   ninguno, termina en verde sin generar ni gastar.
3. Ejecuta plan → generate → validate → assemble con el
   preset/tema/volumen/personaje de la cola, sin esperar a nadie: reintenta
   los fallos pasajeros de la API, acepta las páginas dudosas sin defectos
   (quedan marcadas en el resumen) y cambia por una escena de repuesto las
   que siguen rechazadas. Una página con un defecto real nunca se acepta.
   La portada también se valida (2 intentos como máximo; se queda la mejor).
4. Sube un **artefacto** (`kdp-<fecha>-<id>`, retención 30 días) con
   `summary.md`/`summary.json`, el libro completo en `book/` (páginas
   `print.png` + `page.json`, portada, `book.json`) y, si se ensambló,
   `interior.pdf`, `cover.pdf` y `listing.json` en la raíz del artefacto.
   Si aun así falta alguna página no hay PDFs, el job queda en rojo (GitHub
   avisa por correo) y el resumen dice qué rehacer en local (copia `book/` en
   `output/books/<book-id>/` y ejecuta `generate`, `validate`, `review` y
   `assemble` con `--book <book-id>`: solo rehacen lo que falta).
5. Marca el libro `generated` en `queue/books.yaml` y commitea **solo ese
   archivo** (PDFs e imágenes nunca entran al repo). Si la generación falla
   a mitad, no marca nada, el job queda en rojo y GitHub avisa por correo;
   la semana siguiente reintentaría el mismo libro desde cero (y volvería a
   gastar API), así que conviene mirar el error antes del lunes siguiente.

Qué **no** hace: subir nada a KDP. Amazon bloquea el acceso de agentes de
IA y no hay API de publicación; la revisión página a página y la subida
siguen siendo manuales, con declaración de contenido generado por IA.

### Puesta en marcha (único paso manual)

Añade el secret de la API en GitHub: **Settings → Secrets and variables →
Actions → New repository secret**, nombre exacto **`GEMINI_API_KEY`**, con
tu clave de Google AI Studio. Sin ese secret la Action falla en rojo sin
gastar nada. No pongas la clave en el repo ni en un chat.

### Coste

- Minutos de Actions: gratis en este repo público. El artefacto se borra a
  los 30 días.
- API Gemini/Nano Banana: es el coste real. Con las estimaciones de
  `config.yaml::budget` (0,06 $/imagen, 0,015 $/validación Vision), un libro
  de 50 diseños sale a **~3,90 $ base** (51 imágenes con portada + 51
  validaciones + plan) y cada regeneración suma ~0,075 $; el de Pascua (40
  diseños), ~3,15 $ base. El guardarraíl `budget.max_usd_per_run` corta en **6 $** por
  ejecución antes de pasarse. Son estimaciones del código, no la factura
  real de Google: revisa el consumo en AI Studio tras el primer libro.

### Lanzar a mano, pausar y añadir libros

- **A mano**: pestaña Actions → «Generar libro KDP semanal» → Run workflow.
  Sin inputs genera el primer `pending` de la cola aunque su fecha no haya
  llegado (adelanta la cola una semana). Con `preset`/`theme`/`volume`/
  `character` genera un libro ad-hoc de prueba **sin tocar la cola**
  (también gasta API).
- **Prueba barata de tubería (recomendada antes de la primera semana)**:
  Actions → «Generar libro KDP semanal» → Run workflow → `pages` = `5`
  (preset/tema opcionales: sin ellos usa los del siguiente pendiente de la
  cola como base). Genera solo 5 diseños + portada y deja el artefacto
  descargable (`kdp-<fecha>-<id>-prueba-5-disenos`, con el resumen marcado
  como PRUEBA) para comprobar que plan, generación, validación y ensamblado
  funcionan sin pagar el libro completo. Coste estimado con
  `config.yaml::budget`: 6 imágenes × 0,06 $ + 6 validaciones × 0,015 $ +
  planificación ≈ **0,50 $** (cada regeneración suma ~0,075 $). Con `pages`
  informado la ejecución es **siempre ad-hoc**: no marca ningún libro de la
  cola ni commitea `queue/books.yaml`, la cola queda intacta y el lunes
  programado genera el volumen completo de 50 diseños igual. `pages` debe
  ser un entero entre 1 y 60; otro valor falla antes de gastar API.
- **Pausar**: Actions → «Generar libro KDP semanal» → `···` → Disable
  workflow. Para reanudar, Enable workflow. Ojo: GitHub desactiva los
  schedules de repos públicos tras 60 días sin actividad; el commit semanal
  de la cola cuenta como actividad mientras queden libros.
- **Añadir libros**: edita `queue/books.yaml` (bloque nuevo con `id` único,
  preset, tema, `target_date` en lunes y `status: pending`) y haz push a
  `main`. Para regenerar uno ya generado, vuelve a `pending` y borra
  `generated_at`/`book_id`/`assembled` — regenerar vuelve a gastar API.
