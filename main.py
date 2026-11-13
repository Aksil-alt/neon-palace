"""
Néon Palace - casino de démonstration en crédits fictifs (aucun argent réel).

Lancer : clic droit sur ce fichier -> Run 'main'  (ou : py main.py)
Puis ouvrir http://127.0.0.1:8000 (le navigateur s'ouvre tout seul).
"""

import os
import re
import threading
import webbrowser

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import donnees as db
from jeux import blackjack, crash, hotte_magique as hotte, mines, plinko, roulette
from jeux.commun import ErreurJeu

DOSSIER = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(DOSSIER, "static")
PSEUDO_VALIDE = re.compile(r"^[A-Za-z0-9_\-]{3,20}$")

app = FastAPI(title="Néon Palace")
app.mount("/static", StaticFiles(directory=STATIC), name="static")


# ------------------------------------------------------------ pages
@app.get("/", include_in_schema=False)
def page_accueil():
    return FileResponse(os.path.join(STATIC, "index.html"))


PAGES_JEUX = {"hotte-magique": "hotte.html", "roulette": "roulette.html", "blackjack": "blackjack.html",
              "crash": "crash.html", "mines": "mines.html", "plinko": "plinko.html"}


@app.get("/jeu/{nom}", include_in_schema=False)
def page_jeu(nom: str):
    if nom not in PAGES_JEUX:
        raise HTTPException(404, "Jeu introuvable.")
    return FileResponse(os.path.join(STATIC, PAGES_JEUX[nom]))


# ------------------------------------------------------------ comptes
class Identifiants(BaseModel):
    pseudo: str
    mdp: str


def _connecter(response, joueur_id):
    jeton = db.creer_session(joueur_id)
    response.set_cookie("session", jeton, httponly=True, samesite="lax", max_age=db.DUREE_SESSION)


def _public(j):
    rep = {"pseudo": j["pseudo"], "credits": j["credits"]}
    if j.get("admin"):
        rep["admin"] = True
    return rep


def joueur_requis(request):
    jeton = request.cookies.get("session")
    j = db.joueur_par_jeton(jeton) if jeton else None
    if j is None:
        raise HTTPException(401, "Connecte-toi pour jouer.")
    return j


def _maintenance():
    return db.reglage("maintenance") == "1"


def _verifier_maintenance(j=None):
    if _maintenance() and not (j and j["admin"]):
        raise HTTPException(503, "Le site est en maintenance, reviens dans quelques minutes.")


@app.post("/api/inscription")
def inscription(d: Identifiants, response: Response):
    pseudo = d.pseudo.strip()
    if not PSEUDO_VALIDE.match(pseudo):
        raise HTTPException(400, "Pseudo : 3 à 20 caractères (lettres, chiffres, _ ou -).")
    if len(d.mdp) < 6:
        raise HTTPException(400, "Mot de passe : 6 caractères minimum.")
    if db.reglage("inscriptions_fermees") == "1":
        raise HTTPException(403, "Les inscriptions sont fermées pour le moment.")
    try:
        joueur_id = db.creer_joueur(pseudo, d.mdp)
    except db.PseudoPris:
        raise HTTPException(400, "Ce pseudo est déjà pris.")
    _connecter(response, joueur_id)
    return {"pseudo": pseudo, "credits": db.CREDITS_DEPART}


@app.post("/api/connexion")
def connexion(d: Identifiants, response: Response):
    joueur_id = db.verifier(d.pseudo.strip(), d.mdp)
    if joueur_id is None:
        raise HTTPException(400, "Pseudo ou mot de passe incorrect.")
    if db.est_banni(d.pseudo.strip()):
        raise HTTPException(403, "Ce compte a été suspendu.")
    _connecter(response, joueur_id)
    return _public(db.joueur_par_id(joueur_id))


@app.post("/api/deconnexion")
def deconnexion(request: Request, response: Response):
    jeton = request.cookies.get("session")
    if jeton:
        db.supprimer_session(jeton)
    response.delete_cookie("session")
    return {"ok": True}


@app.get("/api/moi")
def moi(request: Request):
    jeton = request.cookies.get("session")
    j = db.joueur_par_jeton(jeton) if jeton else None
    return _public(j) if j else None


@app.post("/api/recharger")
def recharger(request: Request):
    with db.VERROU:
        j = joueur_requis(request)
        _verifier_maintenance(j)
        if j["credits"] >= db.SEUIL_RECHARGE:
            raise HTTPException(400, f"Recharge possible sous {db.SEUIL_RECHARGE} crédits.")
        if any(isinstance(e, dict) and any(e.get(k) for k in ("fs", "atelier", "main", "partie"))
               for e in j["etat"].values()):
            raise HTTPException(400, "Termine d'abord ta partie en cours.")
        db.sauver(j["id"], db.CREDITS_DEPART, j["etat"])
    return {"credits": db.CREDITS_DEPART}


@app.get("/api/classement")
def classement():
    return db.classement()


@app.get("/api/annonce")
def annonce():
    return {"annonce": db.reglage("annonce"), "maintenance": _maintenance()}


# ------------------------------------------------------------ La Hotte Magique
class Lancer(BaseModel):
    mise: int
    mode: str | None = None


class Achat(BaseModel):
    offre: str
    mise: int


class Ouverture(BaseModel):
    boite: int


@app.get("/api/hotte/infos")
def hotte_infos():
    return hotte.infos()


@app.get("/api/hotte/etat")
def hotte_etat(request: Request):
    j = joueur_requis(request)
    etat = j["etat"].get("hotte") or hotte.etat_vide()
    return {"credits": j["credits"], **hotte.etat_public(etat)}


def _action(request, jeu, fonction, *args):
    """Lit le joueur, applique l'action du jeu et sauvegarde, le tout sous verrou
    (impossible de miser deux fois les mêmes crédits en cliquant très vite)."""
    with db.VERROU:
        j = joueur_requis(request)
        _verifier_maintenance(j)
        etat = j["etat"].setdefault(jeu, {})
        try:
            credits, rep = fonction(etat, j["credits"], *args)
        except ErreurJeu as e:
            raise HTTPException(400, str(e))
        db.sauver(j["id"], credits, j["etat"])
    partie = rep.pop("partie", None) if isinstance(rep, dict) else None
    if partie:  # une manche vient de se terminer : on la note pour le classement
        db.noter_partie(j["id"], jeu, "manche", partie["mise"], partie["gain"])
    return j["id"], rep


def _action_hotte(request, fonction, *args):
    return _action(request, "hotte", fonction, *args)


@app.post("/api/hotte/lancer")
def hotte_lancer(d: Lancer, request: Request):
    joueur_id, rep = _action_hotte(request, hotte.lancer, d.mise, d.mode)
    db.noter_partie(joueur_id, "hotte", rep["type"], rep["cout"], rep["gain"])
    return rep


@app.post("/api/hotte/acheter")
def hotte_acheter(d: Achat, request: Request):
    joueur_id, rep = _action_hotte(request, hotte.acheter, d.offre, d.mise)
    db.noter_partie(joueur_id, "hotte", "achat:" + d.offre, rep["prix"], 0)
    return rep


@app.post("/api/hotte/atelier")
def hotte_atelier(d: Ouverture, request: Request):
    joueur_id, rep = _action_hotte(request, hotte.ouvrir_atelier, d.boite)
    if rep["fini"]:
        db.noter_partie(joueur_id, "hotte", "atelier", 0, rep["gain"])
    return rep


def _lire_etat(request, jeu):
    j = joueur_requis(request)
    return j["etat"].get(jeu) or {}, j["credits"]


# ------------------------------------------------------------ Roulette
class ParisRoulette(BaseModel):
    paris: dict[str, int]


@app.get("/api/roulette/etat")
def roulette_etat(request: Request):
    etat, credits = _lire_etat(request, "roulette")
    return {"credits": credits, "historique": etat.get("historique", [])}


@app.post("/api/roulette/tourner")
def roulette_tourner(d: ParisRoulette, request: Request):
    return _action(request, "roulette", roulette.tourner, d.paris)[1]


# ------------------------------------------------------------ Blackjack
class Mise(BaseModel):
    mise: int


class ActionBJ(BaseModel):
    action: str


@app.get("/api/blackjack/etat")
def blackjack_etat(request: Request):
    etat, credits = _lire_etat(request, "blackjack")
    return {"credits": credits, "main": blackjack.etat_public(etat, credits)}


@app.post("/api/blackjack/donner")
def blackjack_donner(d: Mise, request: Request):
    return _action(request, "blackjack", blackjack.donner, d.mise)[1]


@app.post("/api/blackjack/action")
def blackjack_action(d: ActionBJ, request: Request):
    return _action(request, "blackjack", blackjack.action, d.action)[1]


# ------------------------------------------------------------ Crash
class LancerCrash(BaseModel):
    mise: int
    auto: float | None = None


@app.get("/api/crash/suivi")
def crash_suivi(request: Request):
    return _action(request, "crash", crash.suivre)[1]


@app.post("/api/crash/lancer")
def crash_lancer(d: LancerCrash, request: Request):
    return _action(request, "crash", crash.lancer, d.mise, d.auto)[1]


@app.post("/api/crash/encaisser")
def crash_encaisser(request: Request):
    return _action(request, "crash", crash.suivre, True)[1]


# ------------------------------------------------------------ Mines
class CommencerMines(BaseModel):
    mise: int
    mines: int


class CaseMines(BaseModel):
    case: int


@app.get("/api/mines/etat")
def mines_etat(request: Request):
    etat, credits = _lire_etat(request, "mines")
    return {"credits": credits, "partie": mines.etat_public(etat, credits)}


@app.post("/api/mines/commencer")
def mines_commencer(d: CommencerMines, request: Request):
    return _action(request, "mines", mines.commencer, d.mise, d.mines)[1]


@app.post("/api/mines/reveler")
def mines_reveler(d: CaseMines, request: Request):
    return _action(request, "mines", mines.reveler, d.case)[1]


@app.post("/api/mines/encaisser")
def mines_encaisser(request: Request):
    return _action(request, "mines", mines.encaisser)[1]


# ------------------------------------------------------------ Plinko
class LacherPlinko(BaseModel):
    mise: int
    risque: str


@app.get("/api/plinko/infos")
def plinko_infos():
    return {"rangees": plinko.RANGEES, "tables": plinko.TABLES}


@app.post("/api/plinko/lacher")
def plinko_lacher(d: LacherPlinko, request: Request):
    return _action(request, "plinko", plinko.lacher, d.mise, d.risque)[1]


# ------------------------------------------------------------ panel organisateur (/admin)
def admin_requis(request):
    jeton = request.cookies.get("session")
    j = db.joueur_par_jeton(jeton) if jeton else None
    if j is None or not j["admin"]:
        raise HTTPException(404, "Not Found")  # on ne révèle même pas que la page existe
    return j


def _cible(joueur_id):
    j = db.joueur_par_id(joueur_id)
    if j is None:
        raise HTTPException(404, "Joueur introuvable.")
    return j


@app.get("/admin", include_in_schema=False)
def page_admin(request: Request):
    admin_requis(request)
    return FileResponse(os.path.join(STATIC, "admin.html"))


@app.get("/api/admin/stats", include_in_schema=False)
def admin_stats(request: Request):
    admin_requis(request)
    return db.statistiques()


@app.get("/api/admin/joueurs", include_in_schema=False)
def admin_joueurs(request: Request, q: str = "", tri: str = "credits"):
    admin_requis(request)
    return db.liste_joueurs(q.strip()[:20], tri)


@app.get("/api/admin/joueurs/{joueur_id}", include_in_schema=False)
def admin_fiche(joueur_id: int, request: Request):
    admin_requis(request)
    return db.fiche_joueur(_cible(joueur_id)["id"])


class Credits(BaseModel):
    montant: int
    mode: str = "ajouter"  # "ajouter" (peut être négatif) ou "fixer"


@app.post("/api/admin/joueurs/{joueur_id}/credits", include_in_schema=False)
def admin_credits(joueur_id: int, d: Credits, request: Request):
    a = admin_requis(request)
    with db.VERROU:
        j = _cible(joueur_id)
        nouveau = d.montant if d.mode == "fixer" else j["credits"] + d.montant
        if not 0 <= nouveau <= 1_000_000_000:
            raise HTTPException(400, "Le solde doit rester entre 0 et 1 000 000 000.")
        db.modifier_credits(j["id"], nouveau)
    db.journaliser(a["pseudo"], f"Solde de {j['pseudo']} : {j['credits']} → {nouveau}")
    return {"credits": nouveau}


class Bannir(BaseModel):
    banni: bool


@app.post("/api/admin/joueurs/{joueur_id}/bannir", include_in_schema=False)
def admin_bannir(joueur_id: int, d: Bannir, request: Request):
    a = admin_requis(request)
    j = _cible(joueur_id)
    if j["admin"]:
        raise HTTPException(400, "Impossible de suspendre un organisateur.")
    db.bannir(j["id"], d.banni)
    db.journaliser(a["pseudo"], f"{'Suspension' if d.banni else 'Réactivation'} du compte {j['pseudo']}")
    return {"banni": d.banni}


class NouveauMdp(BaseModel):
    mdp: str


@app.post("/api/admin/joueurs/{joueur_id}/mdp", include_in_schema=False)
def admin_mdp(joueur_id: int, d: NouveauMdp, request: Request):
    a = admin_requis(request)
    j = _cible(joueur_id)
    if len(d.mdp) < 6:
        raise HTTPException(400, "Mot de passe : 6 caractères minimum.")
    db.changer_mdp(j["id"], d.mdp)
    db.journaliser(a["pseudo"], f"Nouveau mot de passe pour {j['pseudo']}")
    return {"ok": True}


@app.post("/api/admin/joueurs/{joueur_id}/debloquer", include_in_schema=False)
def admin_debloquer(joueur_id: int, request: Request):
    a = admin_requis(request)
    with db.VERROU:
        j = _cible(joueur_id)
        db.vider_etat(j["id"])
    db.journaliser(a["pseudo"], f"Parties en cours de {j['pseudo']} réinitialisées")
    return {"ok": True}


@app.delete("/api/admin/joueurs/{joueur_id}", include_in_schema=False)
def admin_supprimer(joueur_id: int, request: Request):
    a = admin_requis(request)
    j = _cible(joueur_id)
    if j["admin"]:
        raise HTTPException(400, "Impossible de supprimer un organisateur.")
    db.supprimer_joueur(j["id"])
    db.journaliser(a["pseudo"], f"Compte {j['pseudo']} supprimé")
    return {"ok": True}


@app.get("/api/admin/parties", include_in_schema=False)
def admin_parties(request: Request, jeu: str | None = None, n: int = 60):
    admin_requis(request)
    return db.parties_recentes(max(1, min(n, 300)), jeu or None)


class Reglages(BaseModel):
    annonce: str = ""
    maintenance: bool = False
    inscriptions_fermees: bool = False


@app.get("/api/admin/reglages", include_in_schema=False)
def admin_reglages(request: Request):
    admin_requis(request)
    return {"annonce": db.reglage("annonce"), "maintenance": _maintenance(),
            "inscriptions_fermees": db.reglage("inscriptions_fermees") == "1"}


@app.post("/api/admin/reglages", include_in_schema=False)
def admin_changer_reglages(d: Reglages, request: Request):
    a = admin_requis(request)
    avant = admin_reglages(request)
    annonce_ = d.annonce.strip()[:300]
    db.changer_reglage("annonce", annonce_)
    db.changer_reglage("maintenance", "1" if d.maintenance else "0")
    db.changer_reglage("inscriptions_fermees", "1" if d.inscriptions_fermees else "0")
    if annonce_ != avant["annonce"]:
        db.journaliser(a["pseudo"], f"Annonce : « {annonce_} »" if annonce_ else "Annonce retirée")
    if d.maintenance != avant["maintenance"]:
        db.journaliser(a["pseudo"], "Maintenance activée" if d.maintenance else "Maintenance désactivée")
    if d.inscriptions_fermees != avant["inscriptions_fermees"]:
        db.journaliser(a["pseudo"], "Inscriptions fermées" if d.inscriptions_fermees else "Inscriptions ouvertes")
    return admin_reglages(request)


@app.get("/api/admin/journal", include_in_schema=False)
def admin_journal(request: Request):
    admin_requis(request)
    return db.journal()


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 8000))
    if "PORT" not in os.environ:  # sur ton PC : ouvre le navigateur tout seul
        threading.Timer(1.5, lambda: webbrowser.open(f"http://127.0.0.1:{port}")).start()
    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=port)
