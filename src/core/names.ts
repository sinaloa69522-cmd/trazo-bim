// Nombres de niveles y espacios en el idioma de las láminas: al pasar el proyecto a EE.UU. los nombres usuales
// en español (Planta baja, Recámara 2, Baño…) se cambian por los de un plano en inglés, y al volver a México
// se regresan. Los nombres que no estén en la lista se dejan como el usuario los escribió.

/** Español → inglés. El primero de cada inglés es el que se usa al volver a español. */
const PAIRS: [string, string][] = [
  ["Planta baja", "First Floor"], ["Planta alta", "Second Floor"], ["Sótano", "Basement"], ["Azotea", "Roof"], ["Tapanco", "Attic"], ["Ático", "Attic"],
  ["Recámara principal", "Primary Bedroom"], ["Recámara", "Bedroom"], ["Dormitorio principal", "Primary Bedroom"], ["Dormitorio", "Bedroom"],
  ["Baño principal", "Primary Bath"], ["Medio baño", "Half Bath"], ["Baño completo", "Full Bath"], ["Baño", "Bath"],
  ["Estar-comedor", "Living / Dining"], ["Sala-comedor", "Living / Dining"], ["Sala, comedor y cocina", "Living, Dining & Kitchen"],
  ["Sala de estar", "Living Room"], ["Sala", "Living Room"], ["Estancia", "Family Room"], ["Comedor", "Dining Room"], ["Cocina", "Kitchen"],
  ["Desayunador", "Breakfast Nook"], ["Despensa", "Pantry"], ["Alacena", "Pantry"], ["Cochera", "Garage"], ["Garaje", "Garage"],
  ["Cuarto de lavado", "Laundry"], ["Lavandería", "Laundry"], ["Patio de servicio", "Laundry"], ["Vestidor", "Walk-in Closet"], ["Clóset", "Closet"],
  ["Estudio", "Study"], ["Oficina", "Office"], ["Pasillo", "Hall"], ["Circulación", "Hall"], ["Vestíbulo", "Foyer"], ["Recibidor", "Foyer"],
  ["Terraza", "Patio"], ["Porche", "Porch"], ["Pórtico", "Porch"], ["Balcón", "Balcony"], ["Bodega", "Storage"], ["Cuarto de máquinas", "Mechanical Room"],
  ["Cuarto de servicio", "Utility Room"], ["Escalera", "Stair"], ["Jardín", "Yard"], ["Habitación", "Room"], ["Nivel", "Level"],
];
const ORD = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];

const key = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const ES_EN = new Map(PAIRS.map(([es, en]) => [key(es), en]));
const EN_ES = new Map<string, string>();
for (const [es, en] of PAIRS) if (!EN_ES.has(key(en))) EN_ES.set(key(en), es);

/** Nombre en inglés de un nivel o espacio con nombre usual en español; "Recámara 2" → "Bedroom 2". */
export function toEnglish(name: string): string {
  const m = /^(.*?)(\s+\d+)?$/.exec(name.trim())!, base = m[1], n = m[2] ?? "";
  // "Planta 1", "Planta 2"…: los pisos sobre la planta baja
  if (key(base) === "planta" && n) return `${ORD[Number(n)] ?? `Floor ${Number(n) + 1}`}${ORD[Number(n)] ? " Floor" : ""}`;
  const en = ES_EN.get(key(base));
  return en ? en + n : name;
}

/** De regreso a español; "Bedroom 2" → "Recámara 2", "Second Floor" → "Planta alta". */
export function toSpanish(name: string): string {
  const m = /^(.*?)(\s+\d+)?$/.exec(name.trim())!, base = m[1], n = m[2] ?? "";
  const o = ORD.findIndex((w) => key(`${w} Floor`) === key(name));
  if (o > 1) return `Planta ${o}`;
  const es = EN_ES.get(key(base));
  return es ? es + n : name;
}
