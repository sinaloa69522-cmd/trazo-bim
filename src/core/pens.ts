// Grosores de línea (plumillas) de los planos, en milímetros sobre el papel, y su equivalente en píxeles CSS
// (96 por pulgada), que es la unidad de los canvas de la planta, las láminas y los alzados.
// Jerarquía usual de dibujo arquitectónico: lo cortado más grueso que lo visto, el muro exterior más que
// el interior, lo cercano más que lo lejano, y el terreno y el contorno del edificio lo que más resalta.

/** Plumillas en mm. */
export const PEN = {
  /** Tramas, juntas de acabados, despiece de carpinterías */
  hair: 0.13,
  /** Mobiliario, abatimientos, cotas, líneas ocultas */
  fine: 0.18,
  /** Lo visto más allá del corte, escaleras, carpinterías en alzado */
  light: 0.25,
  /** Puertas y ventanas en planta, caras cercanas del alzado */
  medium: 0.35,
  /** Muros interiores cortados, contorno del edificio en alzado */
  heavy: 0.5,
  /** Muros exteriores y columnas cortados, lo cortado en sección */
  bold: 0.7,
  /** Línea de terreno */
  xbold: 1.0,
} as const;
export type Pen = keyof typeof PEN;

/** Píxeles CSS de una plumilla (1 px = 0.2646 mm en papel). */
export const pen = (p: Pen) => (PEN[p] * 96) / 25.4;
