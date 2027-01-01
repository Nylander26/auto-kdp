/**
 * listing.json — everything to paste into KDP's "Paperback Details / Content / Pricing"
 * tabs, plus the manual-upload checklist (KDP has no publishing API).
 */
import type { Config } from "../lib/config.js";
import type { BookMeta } from "../lib/types.js";
import { printingCost, royalty, suggestPrice } from "./pricing.js";
import { getCharacter } from "../lib/characters.js";

export function buildListing(book: BookMeta, pageCount: number, illustrations: number, pricing: Config["pricing"]) {
  // Preset books carry a fixed target price (9.99 USD); free-niche books get a suggestion.
  const price = book.targetPriceUsd
    ? {
        price: book.targetPriceUsd,
        royalty: royalty(book.targetPriceUsd, pageCount, book.trim, pricing),
        printing: printingCost(pageCount, book.trim, pricing),
      }
    : suggestPrice(pageCount, book.trim, pricing);
  const character = getCharacter(book.character);
  return {
    details: {
      language: "English",
      title: book.title,
      subtitle: book.subtitle,
      author: book.author,
      description: book.description,
      keywords: book.keywords,
      categories: book.categories,
      lowContent: false,
      adultContent: false,
      readingAge: book.audience === "kids" ? "4-8" : undefined,
      ...(book.series ? { series: { name: book.series.name, volume: book.series.volume } } : {}),
      ...(character ? { character: character.name } : {}),
    },
    content: {
      printOptions: {
        ink: book.paper === "premium-color" ? "Premium color" : "Black & white",
        paper: book.paper === "cream" ? "Cream" : "White",
        trimSize: `${book.trim.replace("x", " x ")} in`,
        bleed: book.bleed ? "Bleed" : "No Bleed",
        coverFinish: "Matte",
      },
      pageCount,
      illustrations,
      files: { interior: "interior.pdf", cover: "cover.pdf" },
      // KDP asks this on the Content tab. All imagery here is AI-generated.
      aiGeneratedContent: { text: "AI-generated, edited by author", images: "AI-generated", translations: "None" },
    },
    pricing: {
      marketplace: "Amazon.com",
      listPriceUsd: price.price,
      printingCostUsd: Math.round(price.printing * 100) / 100,
      estimatedRoyaltyUsd: price.royalty,
    },
    checklist: [
      "Abrir interior.pdf y cover.pdf y revisar cada página (texto raro, cortes, anatomía).",
      "Subir y pasar el Print Previewer de KDP sin errores (márgenes, sangrado, lomo).",
      "Declarar el contenido generado por IA en la pestaña Content.",
      "Sin claims médicos en título, subtítulo, descripción ni keywords (nada de dementia/Alzheimer/therapy/memory/brain health).",
      ...(book.series
        ? [
            `Añadir el título a la serie "${book.series.name}" en KDP con su número de volumen (${book.series.volume}).`,
            "Enlazar el título en la página de autor (Author Central).",
          ]
        : []),
      ...(character
        ? [
            `Revisar que ${character.name} sea reconociblemente el mismo personaje en todas las páginas y en la portada.`,
            `Página "Meet ${character.name}": foto real en grises si se incluyó (--character-photo); sin datos personales.`,
          ]
        : []),
      "Pedir una copia de prueba (proof) antes de publicar el primer libro de una serie.",
      "Verificar que el costo de impresión que muestra KDP coincide con printingCostUsd.",
      "Precio 9.99 USD: no publicar por encima (y por debajo la regalía cae al 50%).",
    ],
  };
}
