// Roulette européenne — le numéro est tiré par le serveur, ici on ne fait que l'animer.

const ROUGES = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const ORDRE = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const JETONS = [[1, "#6b7280"], [5, "#c8102e"], [10, "#2457ff"], [25, "#0a9b4b"], [100, "#111111"], [500, "#8a2be2"]];
const SEG = 360 / 37;

let jeton = +memoire.lire("roulette-jeton") || 10;
let paris = {}, pile = [], precedents = null, enCours = false;
let rotRoue = 0, rotBille = 0;

const couleur = n => n === 0 ? "vert" : ROUGES.has(n) ? "rouge" : "noir";
const total = () => Object.values(paris).reduce((a, b) => a + b, 0);
const point = (r, a) => [r * Math.sin(a * Math.PI / 180), -r * Math.cos(a * Math.PI / 180)];

// ------------------------------------------------------------ roue (SVG)
function construireRoue() {
  const c = { rouge: "#c8102e", noir: "#161616", vert: "#0a9b4b" };
  let poches = "", textes = "", rayons = "";
  ORDRE.forEach((n, i) => {
    const [a0, a1] = [(i - .5) * SEG, (i + .5) * SEG];
    const [x1, y1] = point(138, a0), [x2, y2] = point(138, a1), [x3, y3] = point(96, a1), [x4, y4] = point(96, a0);
    poches += `<path d="M${x4},${y4} L${x1},${y1} A138,138 0 0 1 ${x2},${y2} L${x3},${y3} A96,96 0 0 0 ${x4},${y4} Z" fill="${c[couleur(n)]}" stroke="#d9b45a" stroke-width=".8"/>`;
    textes += `<text transform="rotate(${i * SEG}) translate(0,-125)" text-anchor="middle" dominant-baseline="middle" fill="#fff" font-size="11" font-weight="800" font-family="Poppins,sans-serif">${n}</text>`;
  });
  for (let k = 0; k < 8; k++) rayons += `<rect x="-3" y="-92" width="6" height="70" rx="3" fill="url(#or)" transform="rotate(${k * 45})"/>`;
  $("#roue").innerHTML = `
    <defs>
      <radialGradient id="bois"><stop offset=".85" stop-color="#6b3f12"/><stop offset="1" stop-color="#3a1f06"/></radialGradient>
      <radialGradient id="cone"><stop offset="0" stop-color="#f3d27a"/><stop offset=".35" stop-color="#7a4b12"/><stop offset="1" stop-color="#2e1804"/></radialGradient>
      <linearGradient id="or" x1="0" x2="1"><stop offset="0" stop-color="#8a6510"/><stop offset=".5" stop-color="#ffe59a"/><stop offset="1" stop-color="#8a6510"/></linearGradient>
      <radialGradient id="bille-g" cx=".35" cy=".35"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#b9b9c9"/></radialGradient>
    </defs>
    <circle r="163" fill="url(#bois)"/>
    <circle r="150" fill="#1d0f04" stroke="#d9b45a" stroke-width="2"/>
    <g id="g-roue">${poches}${textes}<circle r="96" fill="url(#cone)" stroke="#d9b45a" stroke-width="2"/>${rayons}<circle r="16" fill="url(#or)"/></g>
    <g id="g-bille"><circle id="bille" cx="0" cy="-144" r="6.5" fill="url(#bille-g)" stroke="#888" stroke-width=".5"/></g>`;
}

function animerRoue(numero) {
  return new Promise(res => {
    const gRoue = $("#g-roue"), gBille = $("#g-bille"), bille = $("#bille");
    const i = ORDRE.indexOf(numero), D = 5600, t0 = performance.now();
    const w0 = rotRoue, w1 = rotRoue + 360 * 3 + Math.random() * 360;
    const b0 = rotBille;
    let b1 = w1 + i * SEG;
    while (b1 > b0 - 360 * 6) b1 -= 360;          // la bille tourne en sens inverse
    const ease = p => 1 - Math.pow(1 - p, 3.4);
    let dernierSeg = 0;
    const etape = t => {
      const p = Math.min(1, (t - t0) / D), e = ease(p);
      rotRoue = w0 + (w1 - w0) * e;
      rotBille = b0 + (b1 - b0) * e;
      gRoue.setAttribute("transform", `rotate(${rotRoue})`);
      gBille.setAttribute("transform", `rotate(${rotBille})`);
      // la bille quitte la piste puis tombe dans la case en rebondissant
      const chute = Math.min(1, Math.max(0, (p - .55) / .3));
      const rebond = chute > 0 && chute < 1 ? Math.abs(Math.sin(chute * Math.PI * 3)) * 9 * (1 - chute) : 0;
      bille.setAttribute("cy", -(144 - 37 * chute + rebond));
      const s = Math.floor((rotBille - rotRoue) / SEG);
      if (s !== dernierSeg && p > .5) { dernierSeg = s; sons.note(2200, 0, .025, "square", .025); }
      if (p < 1) requestAnimationFrame(etape); else res();
    };
    requestAnimationFrame(etape);
  });
}

// ------------------------------------------------------------ tapis
function construireTapis() {
  const t = $("#tapis");
  const cel = (cle, html, classes, col, row) =>
    `<div class="cel ${classes}" data-cle="${cle}" style="grid-column:${col};grid-row:${row}">${html}</div>`;
  let h = cel("n0", "0", "n-vert", "1", "1 / 4");
  for (let c = 0; c < 12; c++)
    for (let r = 0; r < 3; r++) {
      const n = 3 * (c + 1) - r;
      h += cel("n" + n, n, "n-" + couleur(n), c + 2, r + 1);
    }
  ["c3", "c2", "c1"].forEach((k, r) => { h += cel(k, "2:1", "", 14, r + 1); });
  [["d1", "1 à 12"], ["d2", "13 à 24"], ["d3", "25 à 36"]].forEach(([k, l], i) => { h += cel(k, l, "", `${2 + i * 4} / ${6 + i * 4}`, 4); });
  [["manque", "1-18"], ["pair", "PAIR"], ["rouge", '<span class="losange" style="background:#c8102e"></span>'],
   ["noir", '<span class="losange" style="background:#161616;border:1px solid #fff"></span>'], ["impair", "IMPAIR"], ["passe", "19-36"]]
    .forEach(([k, l], i) => { h += cel(k, l, "", `${2 + i * 2} / ${4 + i * 2}`, 5); });
  t.innerHTML = h;
  $$(".cel", t).forEach(c => {
    c.onclick = () => poser(c.dataset.cle);
    c.oncontextmenu = e => { e.preventDefault(); retirer(c.dataset.cle); };
  });
}

function couleurJeton(v) {
  let col = JETONS[0][1];
  for (const [val, c] of JETONS) if (v >= val) col = c;
  return col;
}

function dessinerJetons() {
  $$(".tapis .jeton").forEach(j => j.remove());
  for (const [cle, v] of Object.entries(paris)) {
    const cel = $(`.cel[data-cle="${cle}"]`);
    const j = document.createElement("span");
    j.className = "jeton";
    j.style.setProperty("--jc", couleurJeton(v));
    j.textContent = v >= 1000 ? Math.floor(v / 100) / 10 + "k" : v;
    cel.append(j);
  }
  $("#total").textContent = fmt(total());
}

function poser(cle) {
  if (enCours) return;
  if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return; }
  if (total() + jeton > Casino.joueur.credits) { toast("Pas assez de crédits pour ce jeton."); return; }
  paris[cle] = (paris[cle] || 0) + jeton;
  pile.push([cle, jeton]);
  sons.note(1400, 0, .05, "triangle", .12);
  dessinerJetons();
}

function retirer(cle) {
  if (enCours || !paris[cle]) return;
  const v = Math.min(jeton, paris[cle]);
  paris[cle] -= v;
  if (!paris[cle]) delete paris[cle];
  sons.clic();
  dessinerJetons();
}

// ------------------------------------------------------------ partie
function flash(classe, titre, sous) {
  $(".resultat-flash")?.remove();
  const f = document.createElement("div");
  f.className = "resultat-flash " + classe;
  f.innerHTML = `${titre}${sous ? `<small>${sous}</small>` : ""}`;
  $("#scene").append(f);
  setTimeout(() => f.remove(), 2600);
}

function majHistorique(liste) {
  $("#hist").innerHTML = liste.map(n => `<span class="pastille-h ${couleur(n)}">${n}</span>`).join("");
}

async function tourner() {
  if (enCours) return;
  if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return; }
  if (!total()) { toast("Place au moins un jeton sur le tapis !"); return; }
  enCours = true;
  $("#tourner").disabled = true;
  $$(".cel.gagnante").forEach(c => c.classList.remove("gagnante"));
  $("#numero").className = "roue-numero";
  $("#numero").textContent = "…";
  try {
    const r = await API("/api/roulette/tourner", { paris });
    precedents = { ...paris };
    Casino.ajusterSolde(-r.mise);
    sons.lancer();
    await animerRoue(r.numero);
    $("#numero").textContent = r.numero;
    $("#numero").classList.add(r.couleur);
    r.gagnants.forEach(k => $(`.cel[data-cle="${k}"]`)?.classList.add("gagnante"));
    majHistorique(r.historique);
    Casino.majSolde(r.credits);
    const net = r.gain - r.mise;
    if (r.gain > 0) {
      net >= 0 ? sons.gain() : sons.cadeau(0);
      if (r.gain >= r.mise * 10) sons.gros();
      flash("gagne", `+${fmt(r.gain)}`, `Le ${r.numero} ${r.couleur} est sorti !`);
    } else {
      sons.fin();
      flash("perdu", `${r.numero} ${r.couleur.toUpperCase()}`, "Perdu… retente ta chance !");
    }
  } catch (e) {
    toast(e.message);
    $("#numero").textContent = "?";
  }
  enCours = false;
  $("#tourner").disabled = false;
}

function lier() {
  $("#jetons").innerHTML = JETONS.map(([v, c]) => `<button data-v="${v}" style="--jc:${c}" class="${v === jeton ? "actif" : ""}">${v}</button>`).join("");
  $$("#jetons button").forEach(b => b.onclick = () => {
    jeton = +b.dataset.v;
    memoire.ecrire("roulette-jeton", jeton);
    sons.clic();
    $$("#jetons button").forEach(x => x.classList.toggle("actif", x === b));
  });
  $("#annuler").onclick = () => {
    if (enCours || !pile.length) return;
    const [cle, v] = pile.pop();
    if (paris[cle]) { paris[cle] -= v; if (paris[cle] <= 0) delete paris[cle]; }
    sons.clic(); dessinerJetons();
  };
  $("#effacer").onclick = () => { if (enCours) return; paris = {}; pile = []; sons.clic(); dessinerJetons(); };
  $("#doubler").onclick = () => {
    if (enCours || !total()) return;
    if (total() * 2 > Casino.joueur?.credits) { toast("Pas assez de crédits pour doubler."); return; }
    for (const k in paris) { pile.push([k, paris[k]]); paris[k] *= 2; }
    sons.clic(); dessinerJetons();
  };
  $("#rejouer").onclick = () => {
    if (enCours || !precedents) return;
    paris = { ...precedents }; pile = [];
    sons.clic(); dessinerJetons();
  };
  $("#tourner").onclick = tourner;
  document.addEventListener("keydown", e => {
    if (e.code === "Space" && !e.target.closest("input")) { e.preventDefault(); tourner(); }
  });
}

(async () => {
  construireRoue();
  construireTapis();
  lier();
  dessinerJetons();
  const j = await Casino.init();
  if (!j) { Casino.ouvrirConnexion("inscription"); return; }
  const e = await API("/api/roulette/etat");
  majHistorique(e.historique);
})();
