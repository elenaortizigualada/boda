import guests from "@/public/guests.json"
import { WEDDING_CONFIG } from "@/lib/constants"
import { cookies } from "next/headers"
import { loginSummary } from "./actions"
import { SUMMARY_COOKIE } from "@/lib/summary-auth"

export const dynamic = "force-dynamic"

type RSVPRow = Record<string, string>

type SummaryData = {
  rows: RSVPRow[]
  error?: string
}

const destinationNames = ["Santa Eugenia", "Boadilla", "Moncloa"] as const

async function loadRows(): Promise<SummaryData> {
  const endpoint = new URL(WEDDING_CONFIG.rsvpAutomation.url)
  endpoint.searchParams.set("action", "summary")
  endpoint.searchParams.set("token", WEDDING_CONFIG.rsvpAutomation.token)

  try {
    const response = await fetch(endpoint, { cache: "no-store" })
    if (!response.ok) throw new Error(`Google Sheets respondió con ${response.status}`)

    const data = await response.json()
    if (!data.ok || !Array.isArray(data.rows)) {
      throw new Error(data.error || "La respuesta no contiene datos de RSVP")
    }

    return { rows: data.rows }
  } catch (error) {
    return {
      rows: [],
      error: error instanceof Error ? error.message : "No se han podido cargar las respuestas",
    }
  }
}

function isYes(value: string | undefined) {
  return value?.trim().toLowerCase() === "yes"
}

function isNo(value: string | undefined) {
  return value?.trim().toLowerCase() === "no"
}

function isMaybe(value: string | undefined) {
  return value?.trim().toLowerCase() === "maybe"
}

function countNumbers(value: string | undefined) {
  const match = String(value || "").match(/\d+/)
  return match ? Number(match[0]) : 0
}

function countCompanions(value: string | undefined) {
  const text = String(value || "").trim()
  if (!text) return 0

  return text
    .split(/\s*,\s*|\s+y\s+/i)
    .map((item) => item.trim())
    .filter(Boolean).length
}

function getGuestLabel(row: RSVPRow) {
  const guest = guests.find((item) => String(item.id) === String(row.guestId || "").trim())
  if (guest) return guest.name

  const name = [row.nombre, row.apellidos].filter(Boolean).join(" ").trim()
  return name || `Invitado ${row.guestId || "sin ID"}`
}

function normalizeDestination(value: string | undefined) {
  const normalized = String(value || "").trim().toLowerCase()
  return destinationNames.find((destination) => destination.toLowerCase() === normalized) || null
}

function MetricCard({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return (
    <div className="border border-foreground/15 bg-background/70 p-5">
      <p className="font-sans text-[10px] uppercase tracking-[0.18em] text-foreground/60">{label}</p>
      <p className="mt-3 font-serif text-4xl font-light">{value}</p>
      {detail && <p className="mt-2 text-sm text-foreground/60">{detail}</p>}
    </div>
  )
}

function DataTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  if (!rows.length) return <p className="text-sm text-foreground/60">No hay datos.</p>

  return (
    <div className="overflow-x-auto border border-foreground/10">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-foreground/5 text-[10px] uppercase tracking-[0.14em] text-foreground/60">
          <tr>
            {headers.map((header) => <th key={header} className="px-4 py-3 font-medium">{header}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={`${row.join("-")}-${rowIndex}`} className="border-t border-foreground/10 align-top">
              {row.map((cell, cellIndex) => <td key={`${cell}-${cellIndex}`} className="px-4 py-3 whitespace-pre-wrap">{cell || "—"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default async function SummaryPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const cookieStore = await cookies()
  const isAuthenticated = cookieStore.get(SUMMARY_COOKIE)?.value === "authenticated"
  const params = await searchParams

  if (!isAuthenticated) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-5 text-foreground">
        <form action={loginSummary} className="w-full max-w-sm border border-foreground/15 bg-background/80 p-7">
          <p className="font-sans text-[10px] uppercase tracking-[0.22em] text-foreground/60">Elena & Fran</p>
          <h1 className="mt-3 font-serif text-4xl font-light">Resumen RSVP</h1>
          <p className="mt-3 text-sm text-foreground/60">Introduce la contraseña para consultar las respuestas.</p>
          <label htmlFor="summary-password" className="mt-7 block font-sans text-[10px] uppercase tracking-[0.18em] text-foreground/60">
            Contraseña
          </label>
          <input
            id="summary-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="mt-2 h-12 w-full border border-foreground/25 bg-transparent px-3 text-base outline-none focus:border-foreground"
          />
          {params.error === "1" && <p className="mt-3 text-sm text-red-700">La contraseña no es correcta.</p>}
          <button type="submit" className="mt-6 w-full border border-foreground bg-foreground px-5 py-3 font-sans text-[10px] uppercase tracking-[0.18em] text-background transition-opacity hover:opacity-80">
            Entrar
          </button>
        </form>
      </main>
    )
  }

  const { rows: rawRows, error } = await loadRows()
  const validRows = rawRows.filter((row) => /^\d+$/.test(String(row.guestId || "").trim()))
  const invalidRows = rawRows.filter((row) => !/^\d+$/.test(String(row.guestId || "").trim()))
  const latestByGuest = new Map<string, RSVPRow>()

  validRows.forEach((row) => latestByGuest.set(String(row.guestId).trim(), row))
  const rows = Array.from(latestByGuest.values())
  const totalInvitations = guests.length
  const responded = rows.length
  const confirmedRows = rows.filter((row) => isYes(row.asistencia))
  const declinedRows = rows.filter((row) => isNo(row.asistencia))
  const maybeRows = rows.filter((row) => isMaybe(row.asistencia))
  const confirmedCompanions = confirmedRows.reduce((total, row) => total + countCompanions(row.acompañantes), 0)
  const confirmedPeople = confirmedRows.length + confirmedCompanions
  const pending = Math.max(totalInvitations - responded, 0)
  const dietaryRows = rows.filter((row) => String(row.restriccionesAlimentarias || "").trim())
  const churchBusRows = confirmedRows.filter((row) => isYes(row.autocarIglesiaFinca))
  const returnTransportRows = confirmedRows.filter((row) => isYes(row.necesitaTransporteVuelta))
  const churchBusPassengers = churchBusRows.reduce((total, row) => total + countNumbers(row.pasajerosAutocar), 0)
  const returnPassengers = returnTransportRows.reduce((total, row) => total + countNumbers(row.pasajerosTransporteVuelta), 0)
  const comments = rows.filter((row) => String(row.comentarios || "").trim())
  const issues: string[] = []

  if (invalidRows.length) issues.push(`${invalidRows.length} fila(s) sin guestId numérico`)
  confirmedRows.forEach((row) => {
    if (isYes(row.autocarIglesiaFinca) && countNumbers(row.pasajerosAutocar) === 0) {
      issues.push(`${getGuestLabel(row)}: autocar iglesia-finca sin número de pasajeros`)
    }
    if (isYes(row.necesitaTransporteVuelta)) {
      if (!normalizeDestination(row.destinoTransporteVuelta)) issues.push(`${getGuestLabel(row)}: destino de vuelta no reconocido`)
      if (countNumbers(row.pasajerosTransporteVuelta) === 0) issues.push(`${getGuestLabel(row)}: transporte de vuelta sin pasajeros`)
    }
  })

  const destinationRows = destinationNames.map((destination) => {
    const matching = returnTransportRows.filter((row) => normalizeDestination(row.destinoTransporteVuelta) === destination)
    return [
      destination,
      String(matching.length),
      String(matching.reduce((total, row) => total + countNumbers(row.pasajerosTransporteVuelta), 0)),
    ]
  })

  const respondedGuestIds = new Set(rows.map((row) => String(row.guestId).trim()))
  const respondedGuestRows = guests
    .filter((guest) => respondedGuestIds.has(String(guest.id)))
    .map((guest) => {
      const row = latestByGuest.get(String(guest.id))
      return [guest.name, row?.asistencia || "", row?.fecha || ""]
    })
  const pendingGuestRows = guests
    .filter((guest) => !respondedGuestIds.has(String(guest.id)))
    .map((guest) => [guest.name, String(guest.id)])

  return (
    <main className="min-h-screen bg-background px-5 py-10 text-foreground sm:px-8 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <div className="mb-10 flex flex-col gap-3 border-b border-foreground/15 pb-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-sans text-[10px] uppercase tracking-[0.22em] text-foreground/60">Elena & Fran</p>
            <h1 className="mt-3 font-serif text-5xl font-light">Resumen RSVP</h1>
            <p className="mt-3 text-sm text-foreground/60">Datos actualizados desde la pestaña RSVP de Google Sheets.</p>
          </div>
          <p className="text-sm text-foreground/60">{new Date().toLocaleDateString("es-ES")}</p>
        </div>

        {error && (
          <div className="mb-8 border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            No se han podido cargar los datos: {error}. Comprueba que el Apps Script tenga publicada la acción `summary`.
          </div>
        )}

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Invitaciones" value={totalInvitations} />
          <MetricCard label="Han respondido" value={responded} detail={`${Math.round((responded / totalInvitations) * 100)}% del total`} />
          <MetricCard label="Faltan por responder" value={pending} />
          <MetricCard label="Confirmadas" value={confirmedRows.length} detail={`${confirmedPeople} personas estimadas`} />
          <MetricCard label="No vienen" value={declinedRows.length} />
          <MetricCard label="No lo saben aún" value={maybeRows.length} />
          <MetricCard label="Acompañantes" value={confirmedCompanions} />
          <MetricCard label="Restricciones" value={dietaryRows.length} />
        </section>

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <section>
            <h2 className="mb-4 font-serif text-3xl font-light">Transporte iglesia → finca</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <MetricCard label="Grupos que lo necesitan" value={churchBusRows.length} />
              <MetricCard label="Pasajeros" value={churchBusPassengers} />
            </div>
          </section>

          <section>
            <h2 className="mb-4 font-serif text-3xl font-light">Transporte después de la boda</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <MetricCard label="Grupos que lo necesitan" value={returnTransportRows.length} />
              <MetricCard label="Pasajeros" value={returnPassengers} />
            </div>
          </section>
        </div>

        <section className="mt-12">
          <h2 className="mb-4 font-serif text-3xl font-light">Destinos de vuelta</h2>
          <DataTable headers={["Destino", "Grupos", "Pasajeros"]} rows={destinationRows} />
        </section>

        <section className="mt-12">
          <h2 className="mb-4 font-serif text-3xl font-light">Restricciones alimentarias</h2>
          <DataTable
            headers={["Invitado o grupo", "Restricción"]}
            rows={dietaryRows.map((row) => [getGuestLabel(row), row.restriccionesAlimentarias])}
          />
        </section>

        <section className="mt-12">
          <h2 className="mb-4 font-serif text-3xl font-light">Comentarios</h2>
          <DataTable
            headers={["Invitado o grupo", "Comentario"]}
            rows={comments.map((row) => [getGuestLabel(row), row.comentarios])}
          />
        </section>

        <section className="mt-12">
          <h2 className="mb-4 font-serif text-3xl font-light">Seguimiento de respuestas</h2>
          <div className="grid gap-8 lg:grid-cols-2">
            <div>
              <h3 className="mb-3 font-serif text-2xl font-light">Han respondido ({respondedGuestRows.length})</h3>
              <DataTable headers={["Nombre y apellidos", "Asistencia", "Fecha"]} rows={respondedGuestRows} />
            </div>
            <div>
              <h3 className="mb-3 font-serif text-2xl font-light">Faltan por responder ({pendingGuestRows.length})</h3>
              <DataTable headers={["Nombre y apellidos", "guestId"]} rows={pendingGuestRows} />
            </div>
          </div>
        </section>

        <section className="mt-12 pb-12">
          <h2 className="mb-4 font-serif text-3xl font-light">Revisión de datos</h2>
          {issues.length ? (
            <ul className="space-y-2 border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
              {issues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          ) : (
            <p className="border border-foreground/10 p-5 text-sm text-foreground/60">No hay incidencias detectadas.</p>
          )}
        </section>
      </div>
    </main>
  )
}
