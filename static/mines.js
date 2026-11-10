// Mines — la position des bombes reste secrète sur le serveur jusqu'à la fin.

const champ = champMise($("#mise"), { cle: "mines-mise", defaut: 10 });
const select = $("#nb-mines");
select.innerHTML = Array.from({ length: 24 }, (_, i) => `<option value="${i + 1}">${i + 1} bombe${i ? "s" : ""}</option>`).join("");
select.value = memoire.lire("mines-nb") || 3;

let partie = null, occupe = false;
const fmtMult = m => m == null ? "—" : m.toFixed(2).replace(".", ",") + "×";

function construireGrille() {
  $("#grille").innerHTML = Array.from({ length: 25 }, (_, i) => `<button class="tuile-mine" data-i="${i}" disabled></button>`).join("");
  $$(".tuile-mine").forEach(t => t.onclick = () => reveler(+t.dataset.i));
}

function tuile(i) { return $(`.tuile-mine[data-i="${i}"]`); }

function majPanneau(p) {
  $("#mult").textContent = p ? fmtMult(p.mult) : "—";
  $("#suivant").textContent = p ? fmtMult(p.suivant) : "—";
  $("#trouves").textContent = p ? p.revelees.length : 0;
  $("#potentiel").textContent = p ? fmt(p.gain_potentiel) : "0";
  const btn = $("#jouer");
  if (p) {
    btn.textContent = p.revelees.length ? `ENCAISSER ${fmt(p.gain_potentiel)}` : "CHOISIS UNE CASE";
    btn.className = "btn-jouer" + (p.revelees.length ? " or" : "");
    btn.disabled = !p.revelees.length;
  } else {
    btn.textContent = "COMMENCER";
    btn.className = "btn-jouer";
    btn.disabled = false;
  }
  champ.desactiver(!!p);
  select.disabled = !!p;
}

function commencerAffichage(p) {
  partie = p;
  $(".resultat-flash")?.remove();
  $$(".tuile-mine").forEach(t => {
    t.className = "tuile-mine active-partie";
    t.textContent = "";
    t.disabled = false;
  });
  p.revelees.forEach(i => { const t = tuile(i); t.className = "tuile-mine ouverte diamant"; t.textContent = "💎"; t.disabled = true; });
  majPanneau(p);
}

async function jouer() {
  if (occupe) return;
  if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return; }
  occupe = true;
  try {
    if (!partie) {
      memoire.ecrire("mines-nb", select.value);
      const mise = champ.valeur;
      const r = await API("/api/mines/commencer", { mise, mines: +select.value });
      Casino.ajusterSolde(-mise);
      sons.lancer();
      commencerAffichage(r);
    } else if (partie.revelees.length) {
      const r = await API("/api/mines/encaisser", {});
      fin(r);
    }
  } catch (e) { toast(e.message); }
  occupe = false;
}

async function reveler(i) {
  if (occupe || !partie) return;
  occupe = true;
  try {
    const r = await API("/api/mines/reveler", { case: i });
    if (r.fini) fin(r);
    else {
      const t = tuile(i);
      t.className = "tuile-mine ouverte diamant";
      t.textContent = "💎";
      t.disabled = true;
      sons.cadeau(Math.min(6, r.revelees.length - 1));
      partie = r;
      majPanneau(r);
    }
  } catch (e) { toast(e.message); }
  occupe = false;
}

function fin(r) {
  partie = null;
  r.revelees.forEach(i => { const t = tuile(i); t.className = "tuile-mine ouverte diamant"; t.textContent = "💎"; });
  r.mines.forEach(i => {
    const t = tuile(i);
    t.className = "tuile-mine ouverte bombe" + (i === r.boum ? " boum" : " fantome");
    t.textContent = "💣";
  });
  for (let i = 0; i < 25; i++) {
    const t = tuile(i);
    t.disabled = true;
    if (!t.textContent) { t.className = "tuile-mine ouverte diamant fantome"; t.textContent = "💎"; }
  }
  Casino.majSolde(r.credits);
  majPanneau(null);
  const f = document.createElement("div");
  if (r.boum !== null) {
    sons.note(80, 0, .7, "sawtooth", .25, .3); sons.fin();
    $("#scene").classList.remove("secoue"); void $("#scene").offsetWidth; $("#scene").classList.add("secoue");
    f.className = "resultat-flash perdu";
    f.innerHTML = `BOUM ! 💥<small>Mise perdue : ${fmt(r.mise)}</small>`;
  } else {
    r.gain >= r.mise * 5 ? sons.gros() : sons.gain();
    f.className = "resultat-flash gagne";
    f.innerHTML = `+${fmt(r.gain)}<small>Encaissé à ${fmtMult(r.mult)}</small>`;
  }
  $("#scene").append(f);
  setTimeout(() => f.remove(), 2400);
}

$("#jouer").onclick = jouer;
document.addEventListener("keydown", e => {
  if (e.code === "Space" && !e.target.closest("input, select")) { e.preventDefault(); jouer(); }
});

(async () => {
  construireGrille();
  majPanneau(null);
  const j = await Casino.init();
  if (!j) { Casino.ouvrirConnexion("inscription"); return; }
  const e = await API("/api/mines/etat");
  if (e.partie) { commencerAffichage(e.partie); toast("On reprend ta partie en cours !"); }
})();
