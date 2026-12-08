export default function TermsPage() {
  return (
    <main className="kre-customer min-h-screen bg-black text-white">
      <section className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-14">

        <p className="eyebrow text-champagne">
          K-RÉ
        </p>

        <h1 className="mt-3 font-display text-4xl text-cream sm:text-5xl">
          Conditions de réservation
        </h1>

        <div className="mt-10 space-y-10 text-muted leading-relaxed">

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              1. Objet
            </h2>

            <p>
              K-RÉ permet à plusieurs participants
              de réserver individuellement des places
              au sein d&apos;une même table VIP proposée
              pour un événement partenaire.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              2. Réservation
            </h2>

            <p>
              L&apos;utilisateur sélectionne un événement,
              le nombre de places souhaitées et procède
              au paiement en ligne de l&apos;intégralité
              du prix de ses places, auquel s&apos;ajoutent
              les frais de service K-RÉ indiqués avant
              le paiement.
            </p>

            <p className="mt-3">
              Une réservation n&apos;est considérée comme
              confirmée qu&apos;après validation du
              paiement.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              3. Prix
            </h2>

            <p>
              Le prix d&apos;une place, les frais de
              service K-RÉ et le montant total à payer
              sont indiqués avant validation de la
              réservation.
            </p>

            <p className="mt-3">
              Le prix des places est réglé intégralement
              en ligne. Aucun complément n&apos;est à
              payer sur place, sauf complément demandé
              par l&apos;organisateur lorsqu&apos;une table
              n&apos;est pas complète (article 5).
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              4. Tables partagées
            </h2>

            <p>
              Les utilisateurs de K-RÉ réservent
              des places individuelles sur une table
              pouvant être partagée avec d&apos;autres
              participants.
            </p>

            <p className="mt-3">
              La réservation d&apos;une ou plusieurs
              places ne constitue pas la réservation
              privative de l&apos;ensemble de la table.
            </p>
          </section>

          <section id="table-non-complete" className="scroll-mt-24">
            <h2 className="mb-3 text-xl font-semibold text-cream">
              5. Nombre de participants et table non complète
            </h2>

            <p>
              Certaines offres peuvent être soumises à
              un nombre minimum de participants afin que
              la table partagée soit maintenue.
            </p>

            <p className="mt-3">
              Lorsque cette condition s&apos;applique,
              elle est indiquée sur la page de
              l&apos;événement.
            </p>

            <p className="mt-3">
              Si une table n&apos;est pas complète à
              l&apos;approche de la soirée,
              l&apos;organisateur décide de la suite :
              il peut maintenir la table telle quelle,
              proposer une fusion avec une autre table,
              ou demander un complément de prix aux
              participants.
            </p>

            <p className="mt-3">
              Tu es informé par e-mail et dans ton
              espace « Mes réservations ». Tu peux alors
              accepter la proposition ou demander à être
              remboursé, dans le délai indiqué.
            </p>

            <p className="mt-3">
              Si tu refuses la proposition, ou si
              l&apos;organisateur ne maintient pas la
              table, le prix de tes places t&apos;est
              remboursé.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              6. Présentation du pass
            </h2>

            <p>
              Après confirmation de la réservation,
              l&apos;utilisateur reçoit un pass VIP
              associé à sa réservation.
            </p>

            <p className="mt-3">
              Ce pass peut être demandé lors de
              l&apos;arrivée dans l&apos;établissement.
            </p>

            <p className="mt-3">
              L&apos;utilisateur est responsable de la
              confidentialité de son QR code et de sa
              référence de réservation.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              7. Annulation
            </h2>

            <p>
              Les conditions d&apos;annulation et de
              remboursement applicables sont celles
              indiquées au moment de la réservation.
            </p>

            <p className="mt-3">
              Lorsqu&apos;un remboursement est dû,
              celui-ci est effectué selon les modalités
              précisées par K-RÉ.
            </p>

            <p className="mt-3">
              Le remboursement porte sur le prix des
              places et est effectué sur la carte
              utilisée pour le paiement. Les frais de
              service K-RÉ, affichés avant le paiement,
              ne sont pas remboursés.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              8. Accès à l&apos;établissement
            </h2>

            <p>
              La possession d&apos;une réservation VIP
              ne dispense pas les participants du
              respect du règlement intérieur et des
              règles de sécurité de l&apos;établissement.
            </p>

            <p className="mt-3">
              Les participants doivent notamment se
              conformer aux conditions d&apos;âge et aux
              obligations légales applicables.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              9. Paiement
            </h2>

            <p>
              Les paiements en ligne sont traités via
              Stripe.
            </p>

            <p className="mt-3">
              K-RÉ ne conserve pas directement les
              données complètes de carte bancaire des
              utilisateurs.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-xl font-semibold text-cream">
              10. Contact
            </h2>

            <p>
              Pour toute question concernant une
              réservation :
            </p>

            <p className="mt-2 text-white">
              [TODO : adresse de contact à compléter]
            </p>
          </section>

        </div>
      </section>
    </main>
  );
}
