# Connexion Stripe des organisateurs

Ce document décrit comment un établissement relie son compte Stripe à K-RÉ,
pourquoi les règles sont à la fois souples et strictes, et comment les faire
évoluer sans risque.

## Principe : connexion ≠ activation financière

Deux notions distinctes, qui ne doivent jamais être confondues :

| Notion | Question | Exigence |
| --- | --- | --- |
| **Connexion** | Peut-on rattacher ce compte Stripe à ce club ? | Minimale |
| **Activation financière** | Peut-on encaisser et verser de l'argent ? | Stricte, inchangée |

Un organisateur relie son compte **dès que c'est sûr**, même si Stripe n'a pas
fini ses vérifications. Il voit alors précisément ce qu'il reste à faire. Les
ventes s'ouvrent automatiquement dès que Stripe valide le compte (webhook
`account.updated` / `capability.updated`, ou bouton « Actualiser »).

## Ce qui bloque la connexion

Uniquement ce qui rendrait l'opération dangereuse (`checkConnection` dans
`lib/stripe-account-status.ts`) :

| Motif | Permanent ? | Pourquoi |
| --- | --- | --- |
| Autorisation `read_only` | Non | K-RÉ ne pourrait pas gérer les versements |
| Mélange TEST / LIVE | Non (réglage plateforme) | Éviter qu'un compte réel soit lié à un serveur de test |
| Compte de K-RÉ lui-même | Oui | Éviter de se verser à soi-même |
| Compte rejeté par Stripe (`rejected.*`) | Oui | Stripe l'interdit d'encaisser |
| Compte déjà lié à un autre club | Oui | Un compte = un club (contrainte SQL unique) |

Ne bloquent **plus** : pays, type de tableau de bord, informations soumises,
paiements, versements, capacité de transferts.

## Ce qui bloque les ventes et les versements

Les garde-fous financiers lisent `clubs.stripe_charges_enabled` et
`clubs.stripe_payouts_enabled`. **Leur sémantique n'a pas changé** ; ils ne
passent à vrai que lorsque Stripe a validé le compte (`isFinanciallyReady`) :

- compte relié par OAuth : capacité `transfers` active, paiements, versements,
  informations soumises, pays pris en charge, compte non rejeté ;
- compte créé par K-RÉ : paiements et versements activés par Stripe, non rejeté.

La **règle d'ouverture des ventes** (`isClubSalesOpen`) est identique à celle de
`create_full_payment_reservation` en base : compte relié + paiements activés +
commission configurée par K-RÉ. L'interface l'utilise pour informer ; la base
décide au moment de réserver.

Un transfert d'argent revérifie en plus, en direct auprès de Stripe, que la
capacité `transfers` est active (`lib/stripe-transfers.ts`).

## Pays pris en charge

Stripe supporte les transferts transfrontaliers entre les États-Unis, le
Canada, le Royaume-Uni, l'EEE et la Suisse ; ailleurs, plateforme et compte
connecté doivent être dans la même région
([documentation](https://docs.stripe.com/connect/separate-charges-and-transfers)).

K-RÉ est française et verse en euros : `SETTLEMENT_COUNTRIES` contient l'EEE, le
Royaume-Uni et la Suisse. États-Unis et Canada sont **volontairement exclus**
(conversions de devises et analyse juridique non faites). Les ajouter est un
changement d'une ligne dans cette liste.

## Ce que l'organisateur peut faire sans Stripe

Tout ce qui ne touche pas à l'argent : créer son compte, configurer son
établissement, créer et **publier** ses soirées. Publier n'ouvre pas les
ventes : la page de réservation affiche « Réservations bientôt ouvertes ».

## Débloquer un organisateur

| Situation | Action proposée | Condition (revérifiée en base) |
| --- | --- | --- |
| Inscription Stripe incomplète | Reprendre l'inscription (informations conservées) | — |
| Stripe vérifie | Actualiser le statut | — |
| Informations demandées | Bouton vers Stripe + liste lisible | — |
| Compte inadapté / erreur de sélection | Utiliser un autre compte | Aucun argent en jeu |
| Compte qui ne peut pas recevoir de versements | Créer un compte dédié K-RÉ | Aucun argent en jeu |
| Argent déjà en jeu | Contacter K-RÉ | — |

« Aucun argent en jeu » = aucune ligne dans `payment_transactions` pour le club
(une tentative de paiement en attente compte) **et** ni paiements ni versements
activés. La base refuse le remplacement sinon, quoi que fasse l'interface.

## Fermeture des réservations à acompte

Un déclencheur (`block_new_legacy_deposit_reservations`) refuse la création de
**nouvelles** réservations à acompte. Il ne touche ni à la lecture, ni à la
confirmation, ni au remboursement des réservations existantes.
Échappatoire pour des jeux de données de test, limitée à la transaction :
`select set_config('kre.allow_legacy_deposit_insert', 'on', true);`

## Retour arrière

- Code : revenir au commit précédent.
- Base : la migration est additive. L'ancienne fonction
  `link_club_stripe_oauth_account` est conservée. Pour rouvrir la création de
  réservations à acompte : `drop trigger block_new_legacy_deposit_reservations on public.reservations;`
- Les clubs reliés par la nouvelle fonction restent valides avec l'ancien code :
  les drapeaux financiers conservent leur signification.
