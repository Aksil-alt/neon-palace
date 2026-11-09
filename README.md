# Néon Palace 🎰

Casino de **démonstration** en crédits fictifs : aucun argent réel, rien à acheter ni à retirer.

Premier jeu : **La Hotte Magique**, une machine à sous de Noël (5×3, 10 lignes) avec tours gratuits à multiplicateur, atelier à cadeaux et menu d'achat de bonus.

## Technos
- **Backend** : Python, FastAPI, SQLite. Tous les tirages se font côté serveur.
- **Frontend** : HTML, CSS et JavaScript, sans framework.

## Lancer en local
```bash
pip install -r requirements.txt
python main.py
```
Puis ouvrir http://127.0.0.1:8000

Pour vérifier le taux de retour du jeu : `python -m jeux.hotte_magique --sim`