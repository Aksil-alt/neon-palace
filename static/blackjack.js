// Blackjack — toutes les cartes sont tirées par le serveur (sabot de 6 jeux).

const champ = champMise($("#mise"), { cle: "bj-mise", defaut: 20 });
let occupe = false;
let affiche = { joueur: 0, croupier: 0 };   // nombre de cartes déjà dessinées

function carteHTML(c, delai = 0) {
  if (!c) return `<div class="carte-jeu dos" style="animation-delay:${delai}ms"></div>`;
  const [rang, ens] = c;
  const rouge = ens === "♥" || ens === "♦";
  return `<div class="carte-jeu ${rouge ? "rouge" : ""}" style="animation-delay:${delai}ms">
    <span class="coin">${rang}<br>${ens}</span><span class="centre">${ens}</span><span class="coin bas">${rang}<br>${ens}</span></div>`;
}

function bulle(el, valeur, cartes) {
  el.hidden = false;
  el.textContent = valeur;
  el.classList.toggle("saute", valeur > 21);
  el.classList.toggle("bj", valeur === 21 && cartes === 2);
}

// Ajoute uniquement les nouvelles cartes (pour garder l'animation de distribution)
async function dessinerMain(qui, cartes, intervalle = 260) {
  const zone = $("#cartes-" + qui);
  // la carte cachée du croupier se retourne
  const dos = $(".carte-jeu.dos", zone);
  if (dos && cartes[1]) {
    dos.outerHTML = carteHTML(cartes[1]).replace('class="carte-jeu', 'class="carte-jeu retourne');
    sons.ouvrir();
    await pause(450);
  }
  for (let i = affiche[qui]; i < cartes.length; i++) {
    zone.insertAdjacentHTML("beforeend", carteHTML(cartes[i]));
    affiche[qui] = i + 1;
    sons.note(700 + Math.random() * 200, 0, .08, "triangle", .12, .6);
    await pause(intervalle);
  }
}

function nettoyer() {
  $("#cartes-joueur").innerHTML = $("#cartes-croupier").innerHTML = "";
  $("#val-joueur").hidden = $("#val-croupier").hidden = true;
  affiche = { joueur: 0, croupier: 0 };
  $(".resultat-flash")?.remove();
}

function modeJeu(enMain, peutDoubler = false) {
  $("#donner").hidden = enMain;
  $("#actions").hidden = !enMain;
  $("#doubler").hidden = !enMain || !peutDoubler;
  champ.desactiver(enMain);
}

async function afficher(r, distribution = false) {
  $("#mise-jeu").textContent = fmt(r.mise);
  if (distribution) {
    // ordre réel : joueur, croupier, joueur, croupier
    for (let i = 0; i < 2; i++) {
      await dessinerMain("joueur", r.joueur.slice(0, i + 1));
      const cro = r.fini ? r.croupier.slice(0, i + 1) : [r.croupier[0], null].slice(0, i + 1);
      if (i === 1 && !r.fini) { $("#cartes-croupier").insertAdjacentHTML("beforeend", carteHTML(null)); affiche.croupier = 2; sons.clic(); await pause(260); }
      else await dessinerMain("croupier", cro);
    }
  } else {
    await dessinerMain("joueur", r.joueur);
  }
  bulle($("#val-joueur"), r.valeur_joueur, r.joueur.length);
  if (r.fini) {
    await pause(250);
    await dessinerMain("croupier", r.croupier, 550);
    bulle($("#val-croupier"), r.valeur_croupier, r.croupier.length);
    resultat(r);
    modeJeu(false);
  } else {
    bulle($("#val-croupier"), r.valeur_croupier, 1);
    modeJeu(true, r.peut_doubler);
  }
}

function resultat(r) {
  const textes = {
    blackjack: ["gagne", "BLACKJACK !", `+${fmt(r.gain)}`],
    gagne: ["gagne", "GAGNÉ !", `+${fmt(r.gain)}`],
    egalite: ["egal", "ÉGALITÉ", "Mise remboursée"],
    perdu: ["perdu", "PERDU", r.valeur_croupier === 21 && r.croupier.length === 2 ? "Blackjack du croupier" : `Le croupier fait ${r.valeur_croupier}`],
    saute: ["perdu", "SAUTÉ !", `${r.valeur_joueur}, c'est plus que 21`],
  };
  const [classe, titre, sous] = textes[r.resultat];
  const f = document.createElement("div");
  f.className = "resultat-flash " + classe;
  f.innerHTML = `${titre}<small>${sous}</small>`;
  $("#scene").append(f);
  Casino.majSolde(r.credits);
  if (r.resultat === "blackjack") sons.gros();
  else if (r.resultat === "gagne") sons.gain();
  else if (classe === "perdu") sons.fin();
  else sons.clic();
}

async function donner() {
  if (occupe || !$("#donner").offsetParent) return;
  if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return; }
  occupe = true;
  try {
    const mise = champ.valeur;
    const r = await API("/api/blackjack/donner", { mise });
    nettoyer();
    Casino.ajusterSolde(-mise);
    modeJeu(true, false);
    $("#actions").hidden = true;
    await afficher(r, true);
  } catch (e) { toast(e.message); }
  occupe = false;
}

async function agir(action) {
  if (occupe || $("#actions").hidden) return;
  if (action === "doubler" && $("#doubler").hidden) return;
  occupe = true;
  try {
    const r = await API("/api/blackjack/action", { action });
    if (action === "doubler") Casino.ajusterSolde(-r.mise / 2);
    $("#actions").hidden = true;
    $("#doubler").hidden = true;
    await afficher(r);
  } catch (e) { toast(e.message); }
  occupe = false;
}

$("#donner").onclick = donner;
$("#tirer").onclick = () => agir("tirer");
$("#rester").onclick = () => agir("rester");
$("#doubler").onclick = () => agir("doubler");
document.addEventListener("keydown", e => {
  if (e.target.closest("input")) return;
  const k = e.key.toLowerCase();
  if (e.code === "Space") { e.preventDefault(); donner(); }
  if (k === "t") agir("tirer");
  if (k === "r") agir("rester");
  if (k === "d") agir("doubler");
});

(async () => {
  modeJeu(false);
  const j = await Casino.init();
  if (!j) { Casino.ouvrirConnexion("inscription"); return; }
  const e = await API("/api/blackjack/etat");
  if (e.main) {           // main en cours (page rechargée)
    await afficher(e.main, true);
    toast("On reprend ta main en cours !");
  }
})();
