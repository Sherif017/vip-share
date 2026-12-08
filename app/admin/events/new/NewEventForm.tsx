"use client";

import {
  FormEvent,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useRouter } from "next/navigation";
import { compressImage } from "@/lib/compress-image";

type Club = {
  id: string;
  name: string;
  city: string;
};

type VipTableDraft = {
  localId: string;
  tableNumber: string;
  totalTablePrice: number;
  capacity: number;
  confirmationThreshold: number;
  bookingDeadline: string;
};

function createEmptyTable(
  number = "1"
): VipTableDraft {
  return {
    localId: crypto.randomUUID(),
    tableNumber: number,
    totalTablePrice: 0,
    capacity: 0,
    confirmationThreshold: 0,
    bookingDeadline: "",
  };
}

export default function NewEventForm({
  clubs,
  isManager,
}: {
  clubs: Club[];
  isManager: boolean;
}) {
  const router = useRouter();

  const [clubMode, setClubMode] =
    useState<"existing" | "new">(
      clubs.length > 0
        ? "existing"
        : isManager
          ? "new"
          : "existing"
    );

  const [clubId, setClubId] =
    useState(
      clubs[0]?.id ?? ""
    );

  const [clubName, setClubName] =
    useState("");

  const [clubCity, setClubCity] =
    useState("");

  const [clubAddress, setClubAddress] =
    useState("");

  const [name, setName] =
    useState("");



  const [eventDate, setEventDate] =
    useState("");

  const [startTime, setStartTime] =
    useState("23:30");

  const [endTime, setEndTime] =
    useState("05:00");

  const [music, setMusic] =
    useState("");

  /*
   * Compatibilité interne avec l'ancien schéma :
   * les nouvelles soirées K-RÉ sont désormais 100 % full payment.
   * Cette valeur n'est plus configurable par le club.
   */
  const [commissionPercentage] =
    useState(100);

  const [tables, setTables] =
    useState<VipTableDraft[]>([
      createEmptyTable("1"),
    ]);

  const [posterFile, setPosterFile] =
    useState<File | null>(null);

  const [mapFile, setMapFile] =
    useState<File | null>(null);

  const [loading, setLoading] =
    useState(false);

  const [error, setError] =
    useState("");

  const posterPreview =
    useMemo(() => {
      if (!posterFile) {
        return null;
      }

      return URL.createObjectURL(
        posterFile
      );
    }, [posterFile]);

  const mapPreview =
    useMemo(() => {
      if (!mapFile) {
        return null;
      }

      return URL.createObjectURL(
        mapFile
      );
    }, [mapFile]);

  useEffect(() => {
    return () => {
      if (posterPreview) {
        URL.revokeObjectURL(
          posterPreview
        );
      }
    };
  }, [posterPreview]);

  useEffect(() => {
    return () => {
      if (mapPreview) {
        URL.revokeObjectURL(
          mapPreview
        );
      }
    };
  }, [mapPreview]);

  function updateTable(
    localId: string,
    changes: Partial<VipTableDraft>
  ) {
    setTables((current) =>
      current.map((table) =>
        table.localId === localId
          ? {
              ...table,
              ...changes,
            }
          : table
      )
    );
  }

  function addTable() {
    setTables((current) => {
      const nextNumber =
        current.length + 1;

      return [
        ...current,
        createEmptyTable(
          String(nextNumber)
        ),
      ];
    });
  }

  function removeTable(
    localId: string
  ) {
    setTables((current) => {
      if (current.length === 1) {
        return current;
      }

      return current.filter(
        (table) =>
          table.localId !== localId
      );
    });
  }

  function validateForm() {
    if (
      clubMode === "new" &&
      !isManager
    ) {
      throw new Error(
        "Seul le Manager K-RÉ peut créer un nouveau club."
      );
    }

    if (
      clubMode === "existing" &&
      !clubId
    ) {
      throw new Error(
        "Sélectionne un club."
      );
    }

    if (
      clubMode === "new" &&
      (!clubName.trim() ||
        !clubCity.trim())
    ) {
      throw new Error(
        "Le nom et la ville du club sont obligatoires."
      );
    }

    if (
      !Number.isFinite(
        commissionPercentage
      ) ||
      commissionPercentage <= 0 ||
      commissionPercentage > 100
    ) {
      throw new Error(
        "La commission doit être comprise entre 1 % et 100 %."
      );
    }

    if (tables.length === 0) {
      throw new Error(
        "Ajoute au moins une table."
      );
    }

    const usedNumbers =
      new Set<string>();

    for (const table of tables) {
      const number =
        table.tableNumber
          .trim()
          .toLowerCase();

      if (!number) {
        throw new Error(
          "Chaque table doit avoir un numéro."
        );
      }

      if (
        usedNumbers.has(number)
      ) {
        throw new Error(
          `Le numéro de table "${table.tableNumber}" est utilisé plusieurs fois.`
        );
      }

      usedNumbers.add(number);

      if (
        !Number.isFinite(
          table.totalTablePrice
        ) ||
        table.totalTablePrice <= 0
      ) {
        throw new Error(
          `Le prix de la table ${table.tableNumber} est invalide.`
        );
      }

      if (
        !Number.isInteger(
          table.capacity
        ) ||
        table.capacity < 1
      ) {
        throw new Error(
          `La capacité de la table ${table.tableNumber} est invalide.`
        );
      }

      if (
        !Number.isInteger(
          table.confirmationThreshold
        ) ||
        table.confirmationThreshold <
          1 ||
        table.confirmationThreshold >
          table.capacity
      ) {
        throw new Error(
          `Le seuil de la table ${table.tableNumber} doit être compris entre 1 et ${table.capacity}.`
        );
      }
    }
  }

  async function handleSubmit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    setLoading(true);
    setError("");

    try {
      validateForm();

      const formData =
        new FormData();

      formData.append(
        "clubMode",
        clubMode
      );

      if (
        clubMode === "existing"
      ) {
        formData.append(
          "clubId",
          clubId
        );
      } else {
        formData.append(
          "clubName",
          clubName
        );

        formData.append(
          "clubCity",
          clubCity
        );

        formData.append(
          "clubAddress",
          clubAddress
        );
      }

      formData.append(
        "name",
        name
      );



      formData.append(
        "eventDate",
        eventDate
      );

      formData.append(
        "startTime",
        startTime
      );

      formData.append(
        "endTime",
        endTime
      );

      formData.append(
        "music",
        music
      );

      formData.append(
        "commissionPercentage",
        String(
          commissionPercentage
        )
      );

      const serializedTables =
        tables.map((table) => ({
          tableNumber:
            table.tableNumber.trim(),

          totalTablePrice:
            Number(
              table.totalTablePrice
            ),

          capacity:
            Number(
              table.capacity
            ),

          confirmationThreshold:
            Number(
              table.confirmationThreshold
            ),

          bookingDeadline:
            table.bookingDeadline
              ? new Date(
                  table.bookingDeadline
                ).toISOString()
              : null,
        }));

      formData.append(
        "tables",
        JSON.stringify(
          serializedTables
        )
      );

      if (posterFile) {
        formData.append(
          "poster",
          await compressImage(posterFile)
        );
      }

      if (mapFile) {
        formData.append(
          "tableMap",
          await compressImage(mapFile)
        );
      }

      const response =
        await fetch(
          "/api/admin/events",
          {
            method: "POST",
            body: formData,
          }
        );

      if (response.status === 413) {
        throw new Error(
          "Les images sont trop volumineuses. Essaie des fichiers plus légers."
        );
      }

      let result;

      try {
        result = await response.json();
      } catch {
        throw new Error(
          response.ok
            ? "Réponse inattendue. Vérifie tes soirées avant de réessayer."
            : `Erreur du serveur (${response.status}). Réessaie dans quelques instants.`
        );
      }

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Impossible de créer la soirée."
        );
      }

      router.push(
        `/admin/events/${result.eventId}`
      );

      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Une erreur est survenue."
      );

      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-8"
    >
      {/* CLUB */}

      <section className="rounded-3xl border border-zinc-800 bg-zinc-950 p-6 md:p-8">
        <h2 className="text-xl font-semibold">
          Club
        </h2>

        <p className="mt-2 text-sm text-zinc-500">
          {isManager
            ? "Sélectionne un club existant ou ajoute-en un nouveau."
            : clubs.length > 1
              ? "Sélectionne le club pour lequel tu veux créer cette soirée."
              : "La soirée sera créée pour le club associé à ton compte."}
        </p>

        {isManager && (
          <div className="mt-6 flex gap-3">
            {clubs.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setClubMode(
                    "existing"
                  )
                }
                className={`rounded-full px-4 py-2 text-sm transition ${
                  clubMode ===
                  "existing"
                    ? "kre-primary-cta"
                    : "border border-zinc-700 text-zinc-300"
                }`}
              >
                Club existant
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setClubMode("new")
              }
              className={`rounded-full px-4 py-2 text-sm transition ${
                clubMode === "new"
                  ? "kre-primary-cta"
                  : "border border-zinc-700 text-zinc-300"
              }`}
            >
              Nouveau club
            </button>
          </div>
        )}

        {clubMode ===
        "existing" ? (
          <div className="mt-6">
            <label className="block text-sm text-zinc-400">
              Club
            </label>

            {!isManager &&
            clubs.length === 1 ? (
              <div className="mt-2 rounded-xl border border-zinc-800 bg-black px-4 py-3">
                <p className="font-medium text-white">
                  {clubs[0].name}
                </p>
                <p className="mt-1 text-sm text-zinc-500">
                  {clubs[0].city}
                </p>
              </div>
            ) : (
              <select
                value={clubId}
                onChange={(e) =>
                  setClubId(
                    e.target.value
                  )
                }
                className="mt-2 block w-full min-w-0 max-w-full box-border text-base rounded-xl border border-zinc-800 bg-black px-4 py-3 outline-none"
              >
                {clubs.map(
                  (club) => (
                    <option
                      key={club.id}
                      value={club.id}
                    >
                      {club.name} ·{" "}
                      {club.city}
                    </option>
                  )
                )}
              </select>
            )}
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 min-w-0 gap-4 md:grid-cols-2">
            <Input
              label="Nom du club"
              value={clubName}
              onChange={
                setClubName
              }
              required
            />

            <Input
              label="Ville"
              value={clubCity}
              onChange={
                setClubCity
              }
              required
            />

            <div className="md:col-span-2">
              <Input
                label="Adresse"
                value={
                  clubAddress
                }
                onChange={
                  setClubAddress
                }
              />
            </div>
          </div>
        )}
      </section>

      {/* SOIRÉE */}

      <section className="rounded-3xl border border-zinc-800 bg-zinc-950 p-6 md:p-8">
        <h2 className="text-xl font-semibold">
          Soirée
        </h2>

        <div className="mt-6 grid grid-cols-1 min-w-0 gap-4 md:grid-cols-2">
          <Input
            label="Nom de la soirée"
            value={name}
            onChange={
              setName
            }
            required
          />



          <Input
            label="Date"
            type="date"
            value={eventDate}
            onChange={
              setEventDate
            }
            required
          />

          <Input
            label="Heure de début"
            type="time"
            value={startTime}
            onChange={
              setStartTime
            }
            required
          />

          <Input
            label="Heure de fin"
            type="time"
            value={endTime}
            onChange={
              setEndTime
            }
            required
          />

          <div className="md:col-span-2">
            <Input
              label="Musique"
              value={music}
              onChange={setMusic}
              placeholder="Rap · Afro · Hip-Hop"
            />
          </div>
        </div>
      </section>

      {/* VISUELS */}

      <section className="rounded-3xl border border-zinc-800 bg-zinc-950 p-6 md:p-8">
        <h2 className="text-xl font-semibold">
          Visuels
        </h2>

        <p className="mt-2 text-sm text-zinc-500">
          Ajoute l&apos;affiche de la
          soirée et, si disponible, le
          plan des tables du club.
        </p>

        <div className="mt-6 grid grid-cols-1 min-w-0 gap-6 md:grid-cols-2">
          <ImagePicker
            label="Affiche / photo de la soirée"
            file={posterFile}
            preview={posterPreview}
            onChange={
              setPosterFile
            }
          />

          <ImagePicker
            label="Map des tables / carrés"
            file={mapFile}
            preview={mapPreview}
            onChange={setMapFile}
          />
        </div>

        <p className="mt-5 text-xs text-zinc-600">
          Formats acceptés : JPG, PNG
          et WebP. Compression automatique des images.
        </p>
      </section>

      {/* PAIEMENT CLIENT */}

      <section className="rounded-3xl border border-emerald-900/40 bg-emerald-950/10 p-6 md:p-8">
        <h2 className="text-xl font-semibold">
          Paiement client
        </h2>

        <p className="mt-2 max-w-2xl text-sm text-zinc-400">
          Les nouvelles réservations K-RÉ sont réglées intégralement
          en ligne. Le client paie le prix de ses places ainsi que les
          frais de service K-RÉ au moment de la réservation.
        </p>

        <p className="mt-4 text-sm font-semibold text-emerald-400">
          100 % du prix VIP payé en ligne
        </p>
      </section>

      {/* TABLES */}

      <section className="rounded-3xl border border-zinc-800 bg-zinc-950 p-6 md:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">
              Tables VIP
            </h2>

            <p className="mt-2 text-sm text-zinc-500">
              Crée toutes les tables
              proposées pour cette
              soirée.
            </p>
          </div>

          <button
            type="button"
            onClick={addTable}
            className="rounded-full border border-zinc-700 px-5 py-3 text-sm font-medium transition hover:border-white"
          >
            + Ajouter une table
          </button>
        </div>

        <div className="mt-8 space-y-6">
          {tables.map(
            (table, index) => {
              const pricePerPerson =
                table.capacity > 0
                  ? table.totalTablePrice /
                    table.capacity
                  : 0;


              return (
                <div
                  key={
                    table.localId
                  }
                  className="rounded-3xl border border-zinc-800 bg-black p-5 md:p-6"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs uppercase tracking-[0.25em] text-zinc-600">
                        Table{" "}
                        {index + 1}
                      </p>

                      <h3 className="mt-2 text-lg font-semibold">
                        Table n°
                        {table.tableNumber ||
                          "—"}
                      </h3>
                    </div>

                    {tables.length >
                      1 && (
                      <button
                        type="button"
                        onClick={() =>
                          removeTable(
                            table.localId
                          )
                        }
                        className="text-sm text-red-400 transition hover:text-red-300"
                      >
                        Supprimer
                      </button>
                    )}
                  </div>

                  <div className="mt-6 grid grid-cols-1 min-w-0 gap-4 md:grid-cols-2">
                    <Input
                      label="Numéro de table"
                      value={
                        table.tableNumber
                      }
                      onChange={(
                        value
                      ) =>
                        updateTable(
                          table.localId,
                          {
                            tableNumber:
                              value,
                          }
                        )
                      }
                      placeholder="04"
                      required
                    />

                    <NumberInput
                      label="Prix total de la table (€)"
                      value={
                        table.totalTablePrice
                      }
                      onChange={(
                        value
                      ) =>
                        updateTable(
                          table.localId,
                          {
                            totalTablePrice:
                              value,
                          }
                        )
                      }
                      min={1}
                      step={0.01}
                    />

                    <NumberInput
                      label="Capacité maximale"
                      value={
                        table.capacity
                      }
                      onChange={(
                        value
                      ) =>
                        updateTable(
                          table.localId,
                          {
                            capacity:
                              value,
                          }
                        )
                      }
                      min={1}
                      step={1}
                    />

                    <NumberInput
                      label="Seuil de confirmation"
                      value={
                        table.confirmationThreshold
                      }
                      onChange={(
                        value
                      ) =>
                        updateTable(
                          table.localId,
                          {
                            confirmationThreshold:
                              value,
                          }
                        )
                      }
                      min={1}
                      max={
                        table.capacity
                      }
                      step={1}
                    />

                    <div className="md:col-span-2">
                      <Input
                        label="Échéance des réservations"
                        type="datetime-local"
                        value={
                          table.bookingDeadline
                        }
                        onChange={(
                          value
                        ) =>
                          updateTable(
                            table.localId,
                            {
                              bookingDeadline:
                                value,
                            }
                          )
                        }
                      />
                    </div>
                  </div>

                  <div className="mt-6 grid grid-cols-1 min-w-0 gap-3 md:grid-cols-2">
                    <SummaryCard
                      label="Prix VIP / personne"
                      value={`${pricePerPerson.toFixed(
                        2
                      )} €`}
                    />

                    <SummaryCard
                      label="Paiement"
                      value="100 % en ligne"
                    />
                  </div>
                </div>
              );
            }
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-2xl border border-red-900 bg-red-950/20 px-5 py-4 text-sm text-red-400">
          {error}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={loading}
          className="rounded-full kre-primary-cta px-8 py-4 font-semibold transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading
            ? "Création..."
            : "Créer la soirée"}
        </button>
      </div>
    </form>
  );
}

function Input({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (
    value: string
  ) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <div className="min-w-0">
      <label className="block text-sm text-zinc-400">
        {label}
      </label>

      <input
        type={type}
        required={required}
        value={value}
        placeholder={placeholder}
        onChange={(e) =>
          onChange(
            e.target.value
          )
        }
        className="mt-2 block w-full min-w-0 max-w-full box-border text-base rounded-xl border border-zinc-800 bg-black px-4 py-3 outline-none transition focus:border-zinc-500"
      />
    </div>
  );
}

function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  const integerOnly = !label.toLowerCase().includes("prix");

  const displayValue =
    draft ?? (Number.isFinite(value) && value !== 0
      ? String(value)
      : "");

  return (
    <div className="min-w-0">
      <label className="block text-sm text-zinc-400">
        {label}
      </label>

      <input
        type="text"
        inputMode={integerOnly ? "numeric" : "decimal"}
        placeholder={integerOnly ? "Ex : 10" : "Ex : 1000"}
        value={displayValue}
        required
        onChange={(e) => {
          let raw = e.target.value.replace(",", ".");

          const valid = integerOnly
            ? /^\d*$/.test(raw)
            : /^\d*(?:\.\d{0,2})?$/.test(raw);

          if (!valid) return;

          raw = raw.replace(/^0+(?=\d)/, "");

          if (raw.startsWith(".")) {
            raw = "0" + raw;
          }

          setDraft(raw);
          onChange(raw === "" ? 0 : Number(raw));
        }}
        onBlur={() => setDraft(null)}
        className="mt-2 block w-full min-w-0 max-w-full box-border rounded-xl border border-zinc-800 bg-black px-4 py-3 text-base outline-none transition focus:border-zinc-500"
        aria-label={label}
        aria-invalid={
          value !== 0 &&
          ((min !== undefined && value < min) ||
            (max !== undefined && value > max))
        }
      />
    </div>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4">
      <p className="text-xs text-zinc-500">
        {label}
      </p>

      <p className="mt-2 text-xl font-semibold">
        {value}
      </p>
    </div>
  );
}

function ImagePicker({
  label,
  file,
  preview,
  onChange,
}: {
  label: string;
  file: File | null;
  preview: string | null;
  onChange: (
    file: File | null
  ) => void;
}) {
  return (
    <div className="min-w-0">
      <label className="block text-sm text-zinc-400">
        {label}
      </label>

      <label className="mt-2 flex cursor-pointer items-center justify-center rounded-2xl border border-dashed border-zinc-700 bg-black px-5 py-8 text-center transition hover:border-zinc-500">
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) =>
            onChange(
              e.target
                .files?.[0] ??
                null
            )
          }
        />

        <div>
          <p className="font-medium">
            {file
              ? "Changer l'image"
              : "Choisir une image"}
          </p>

          {file && (
            <p className="mt-1 max-w-xs truncate text-xs text-zinc-500">
              {file.name}
            </p>
          )}
        </div>
      </label>

      {preview && (
        <div className="mt-4 overflow-hidden rounded-2xl border border-zinc-800">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview}
            alt={label}
            className="h-64 w-full object-cover"
          />
        </div>
      )}

      {file && (
        <button
          type="button"
          onClick={() =>
            onChange(null)
          }
          className="mt-3 text-sm text-red-400 transition hover:text-red-300"
        >
          Retirer l&apos;image
        </button>
      )}
    </div>
  );
}
