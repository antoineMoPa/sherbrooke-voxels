import type { MapMeta } from "../shared/format";

const link = (url: string, text: string) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;

export function renderAbout(dialog: HTMLDialogElement, { stats }: MapMeta): void {
  const n = (key: string) => (stats[key] ?? 0).toLocaleString("fr-CA");
  const rows: [string, string][] = [
    ["Relief, toits, arbres", `Lidar 1 m, ${link("https://open.canada.ca/data/fr/dataset/0fe65119-e96e-4a57-8bfe-9d9245fba06b", "MNEHR, Ressources naturelles Canada")}. ${n("buildingsFromLidar")} bâtiments mesurés.`],
    ["Étages", `${link("https://www.donneesquebec.ca/recherche/dataset/roles-d-evaluation-fonciere-du-quebec", "Rôle d'évaluation foncière 2026")} (CC BY 4.0), pour ${n("floorsFromRoll")} bâtiments.`],
    [`${n("heroBuildings")} bâtiments détaillés`, "Couleurs, fenêtres et formes relevées sur des photos de Panoramax (CC BY-SA 4.0) et de Wikimedia Commons, et sur les orthophotos GéoMont 2023 (CC BY 4.0). Aucune photo n'est incluse."],
    ["Rues, rivières, ponts, barrages", `${link("https://www.openstreetmap.org/copyright", "© les contributeurs d'OpenStreetMap")} (ODbL).`],
    ["Couleurs des toits et des murs", `Relevées sur les ${link("https://www.donneesquebec.ca/recherche/dataset/orthophotographies-gouvernement-du-quebec", "orthophotos GéoMont 2023")} (CC BY 4.0) : les toits, et ${n("wallsMeasured")} murs clairs au soleil.`],
    ["Glace, eau libre, conifères", "Image Sentinel-2 du 6 février 2024 (données Copernicus modifiées)."],
    ["Croix du mont Bellevue", "Hauteur et bras mesurés au lidar. Néons rouges d'après une photo de décembre 2022."],
    ["Barrage Abénaquis", `Couleurs décrites par ${link("https://latribune.ca/archives/la-gorge-de-la-riviere-magog-sillumine-82ee688cc17ae7103945f2e170b0a61a", "La Tribune, 19 déc. 2009")}.`],
    ["Pont des Grandes-Fourches", `Éclairage d'après ${link("https://www.exp.com/fr/nouvelles/la-conception-de-leclairage-du-pont-des-grandes-fourches-primee/", "les photos d'EXP, 2025")}.`],
    ["Décorations des Fêtes", `Rues nommées par ${link("https://www.sherbrooke.ca/fr/vie-municipale/actualites/communiques-de-presse/1243/sherbrooke-s-illumine-pour-le-temps-des-fetes", "la Ville, 13 nov. 2026")}.`],
    ["Marché de Noël de la Gare", `Décor d'après les photos de ${link("https://www.bonjourquebec.com/fr-ca/repertoire/evenements/noel-au-marche-de-la-gare-de-sherbrooke/0sx6", "Bonjour Québec")}. Aucune photo n'est incluse.`],
    ["Ce qui est estimé", `Emplacement exact des globes, des sapins coupés et de l'arche du marché de Noël. Couleur des autres murs, trajets et couleurs des autos, fenêtres allumées, côtés invisibles sur les photos, branches des ${n("trees")} arbres, hauteur totale du Monument aux Braves, ${n("lampsInferred")} lampadaires espacés le long des rues, hauteur du grand sapin, largeur et courbe d'arche du pont des Grandes-Fourches, blanc des barrages Frontenac et Paton. ${n("buildingsHeightUnknown")} bâtiments sans hauteur connue sont dessinés à 2 m.`],
  ];
  dialog.innerHTML = `<h2>D'où viennent les voxels</h2><table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table><form method="dialog"><button>Fermer</button></form>`;
}
