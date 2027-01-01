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
bloquea detalle fino, zonas menores de ~1 cm y más de ~10 regiones.
