/**
 * Endpoint para recibir las respuestas RSVP de la web de la boda y guardarlas en Google Sheets.
 *
 * Configuración:
 * 1. Pega este archivo en Extensiones > Apps Script dentro del Google Sheet.
 * 2. Cambia API_TOKEN por un valor propio.
 * 3. Despliega el proyecto como Aplicación web.
 */

const CONFIG = {
  SHEET_ID: "1P4J2nNd0oT2K-qGX4aCWD7v7QmVptB0NU52Vnln5YAE",
  SHEET_NAME: "RSVP",
  REVIEW_SHEET_NAME: "RSVP_Import_Review",
  API_TOKEN: "elena-fran-rsvp-2026",
  GMAIL_QUERY: 'in:anywhere subject:"Nueva Respuesta - Boda Elena & Fran"',
}

const HEADERS = [
  "fecha",
  "guestId",
  "nombre",
  "apellidos",
  "asistencia",
  "acompañantes",
  "restriccionesAlimentarias",
  "autocarIglesiaFinca",
  "pasajerosAutocar",
  "necesitaTransporteVuelta",
  "destinoTransporteVuelta",
  "pasajerosTransporteVuelta",
  "comentarios",
  "guestIdentifier",
]

const REVIEW_HEADERS = [
  "messageId",
  ...HEADERS,
  "asunto",
  "remitente",
  "cuerpoOriginal",
  "importado",
]

function doGet(e) {
  const action = e && e.parameter ? e.parameter.action : ""
  const token = e && e.parameter ? e.parameter.token : ""

  if (action === "summary") {
    if (CONFIG.API_TOKEN && token !== CONFIG.API_TOKEN) {
      return jsonResponse({ ok: false, error: "Token no válido" })
    }

    return jsonResponse({ ok: true, rows: readRsvpRows() })
  }

  return jsonResponse({ ok: true, service: "wedding-rsvp" })
}

function readRsvpRows() {
  const sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(CONFIG.SHEET_NAME)
  if (!sheet || sheet.getLastRow() < 2) return []

  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getDisplayValues()
  const headers = values.shift()

  return values
    .filter((row) => row.some((cell) => String(cell).trim() !== ""))
    .map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] || ""])))
}

function authorize() {
  const sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(CONFIG.SHEET_NAME)
  if (!sheet) {
    throw new Error(`No existe la pestaña ${CONFIG.SHEET_NAME}`)
  }

  GmailApp.search(CONFIG.GMAIL_QUERY, 0, 1)
  Logger.log(`Autorizado correctamente: ${sheet.getName()}`)
}

/**
 * Importación puntual de los correos antiguos de Formspree.
 * Ejecutar manualmente una sola vez desde el editor de Apps Script.
 */
function importFormspreeEmails() {
  const properties = PropertiesService.getScriptProperties()
  const importedIds = new Set(JSON.parse(properties.getProperty("FORMSPREE_IMPORTED_IDS") || "[]"))
  const threads = GmailApp.search(CONFIG.GMAIL_QUERY, 0, 100)
  Logger.log(`Búsqueda: ${CONFIG.GMAIL_QUERY}`)
  Logger.log(`Hilos encontrados: ${threads.length}`)
  let imported = 0
  let skipped = 0

  threads.forEach((thread) => {
    thread.getMessages().forEach((message) => {
      const messageId = message.getId()
      if (importedIds.has(messageId)) return

      const data = parseFormspreeEmail(message.getPlainBody(), message.getBody())
      if (!data.guestId) {
        saveImportReview(message, data)
        skipped += 1
        importedIds.add(messageId)
        return
      }

      upsertResponse(data, message.getDate())
      imported += 1
      importedIds.add(messageId)
    })
  })

  properties.setProperty("FORMSPREE_IMPORTED_IDS", JSON.stringify(Array.from(importedIds)))
  Logger.log(`Importación terminada. Importados: ${imported}. Sin guestId: ${skipped}.`)
}

function resetFormspreeImport() {
  PropertiesService.getScriptProperties().deleteProperty("FORMSPREE_IMPORTED_IDS")
  Logger.log("Marcadores de importación borrados. Puedes volver a ejecutar importFormspreeEmails.")
}

function debugLatestFormspreeEmail() {
  const threads = GmailApp.search(CONFIG.GMAIL_QUERY, 0, 1)
  Logger.log(`Hilos encontrados: ${threads.length}`)
  if (!threads.length) return

  const message = threads[0].getMessages().pop()
  const plainBody = message.getPlainBody()
  const htmlBody = message.getBody()
  const parsed = parseFormspreeEmail(plainBody, htmlBody)

  Logger.log(`Asunto: ${message.getSubject()}`)
  Logger.log(`Remitente: ${message.getFrom()}`)
  Logger.log(`Texto plano, primeros 2000 caracteres:\n${plainBody.slice(0, 2000)}`)
  Logger.log(`Campos detectados: ${JSON.stringify(parsed)}`)
}

function importReviewedRows() {
  migrateReviewToRsvp()
}

/**
 * Copia directamente las filas de RSVP_Import_Review a RSVP.
 * No consulta Gmail ni vuelve a interpretar el contenido de los correos.
 */
function migrateReviewToRsvp() {
  const spreadsheet = SpreadsheetApp.openById(CONFIG.SHEET_ID)
  const source = spreadsheet.getSheetByName(CONFIG.REVIEW_SHEET_NAME)
  const target = spreadsheet.getSheetByName(CONFIG.SHEET_NAME)

  if (!source || !target || source.getLastRow() < 2) {
    Logger.log("No hay datos para migrar o falta alguna de las pestañas.")
    return
  }

  const sourceHeaders = source.getRange(1, 1, 1, source.getLastColumn()).getDisplayValues()[0]
  const targetHeaders = target.getRange(1, 1, 1, target.getLastColumn()).getDisplayValues()[0]
  const sourceIndexes = Object.fromEntries(sourceHeaders.map((header, index) => [header, index]))
  const targetIndexes = Object.fromEntries(targetHeaders.map((header, index) => [header, index]))
  const sourceRows = source.getRange(2, 1, source.getLastRow() - 1, source.getLastColumn()).getValues()

  let migrated = 0
  let skipped = 0

  sourceRows.forEach((sourceRow) => {
    const guestIdIndex = sourceIndexes.guestId
    const guestId = guestIdIndex === undefined ? "" : String(sourceRow[guestIdIndex] || "").trim()
    if (!/^\d+$/.test(guestId)) {
      skipped += 1
      return
    }

    const targetRow = targetHeaders.map((header) => {
      const sourceIndex = sourceIndexes[header]
      return sourceIndex === undefined ? "" : sourceRow[sourceIndex]
    })

    const targetGuestIdIndex = targetIndexes.guestId
    const targetLastRow = target.getLastRow()
    let existingRow = null

    if (targetLastRow >= 2 && targetGuestIdIndex !== undefined) {
      const targetGuestIds = target
        .getRange(2, targetGuestIdIndex + 1, targetLastRow - 1, 1)
        .getDisplayValues()
      const foundIndex = targetGuestIds.findIndex((row) => String(row[0]).trim() === guestId)
      if (foundIndex !== -1) existingRow = foundIndex + 2
    }

    if (existingRow) {
      target.getRange(existingRow, 1, 1, targetRow.length).setValues([targetRow])
    } else {
      target.getRange(target.getLastRow() + 1, 1, 1, targetRow.length).setValues([targetRow])
    }

    migrated += 1
  })

  Logger.log(`Migración terminada. Filas migradas: ${migrated}. Filas omitidas sin guestId numérico: ${skipped}.`)
}

function reparseImportReview() {
  const sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(CONFIG.REVIEW_SHEET_NAME)
  if (!sheet || sheet.getLastRow() < 2) {
    Logger.log("No hay filas en la pestaña de revisión.")
    return
  }

  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, REVIEW_HEADERS.length).getValues()
  const indexes = Object.fromEntries(REVIEW_HEADERS.map((header, index) => [header, index]))
  let reparsed = 0

  values.forEach((row) => {
    const body = String(row[indexes.cuerpoOriginal] || "")
    if (!body) return

    const data = parseFormspreeEmail(body, body)
    HEADERS.forEach((header) => {
      const shouldKeepManualGuestId = header === "guestId" && !data[header]
      if (header !== "fecha" && data[header] !== undefined && !shouldKeepManualGuestId) {
        row[indexes[header]] = data[header]
      }
    })
    row[indexes.importado] = ""
    reparsed += 1
  })

  sheet.getRange(2, 1, values.length, REVIEW_HEADERS.length).setValues(values)
  Logger.log(`Filas de revisión reprocesadas: ${reparsed}.`)
}

function parseFormspreeEmail(body, htmlBody) {
  const fields = [
    "firstName",
    "lastName",
    "companions",
    "dietary",
    "busPassengers",
    "returnTransportPassengers",
    "message",
    "_replyto",
    "attendance",
    "usesBus",
    "needsReturnTransport",
    "returnTransportStop",
    "guestId",
    "guestIdentifier",
  ]
  const data = {}
  const sources = [body, htmlToText(htmlBody)]

  sources.forEach((source) => {
    const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      const inlineMatch = line.match(/^([^:]+):\s*(.*)$/)
      if (inlineMatch && fields.includes(inlineMatch[1].trim())) {
        data[inlineMatch[1].trim()] = inlineMatch[2].trim()
        continue
      }

      if (!fields.includes(line)) continue

      const nextLine = lines[index + 1] || ""
      data[line] = fields.includes(nextLine) || isEmailFooter(nextLine) ? "" : nextLine
    }
  })

  if (!data.guestId && data.guestIdentifier) {
    const match = String(data.guestIdentifier).match(/(?:Code:\s*)?(\d+)/i)
    if (match) data.guestId = match[1]
  }

  if (data.guestId && !/^\d+$/.test(String(data.guestId).trim())) {
    data.guestId = ""
  }

  return data
}

function isEmailFooter(line) {
  return /^(Submitted\b|Mark as spam\b|You are receiving this because\b|Don't want these emails\b)/i.test(line)
}

function htmlToText(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|td|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
}

function saveImportReview(message, data) {
  const spreadsheet = SpreadsheetApp.openById(CONFIG.SHEET_ID)
  let sheet = spreadsheet.getSheetByName(CONFIG.REVIEW_SHEET_NAME)
  if (!sheet) sheet = spreadsheet.insertSheet(CONFIG.REVIEW_SHEET_NAME)

  if (!sheet.getRange(1, 1).getValue()) {
    sheet.getRange(1, 1, 1, REVIEW_HEADERS.length).setValues([REVIEW_HEADERS])
    sheet.setFrozenRows(1)
  }

  const messageId = message.getId()
  const lastRow = sheet.getLastRow()
  const existingRows = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues()
  const existingIndex = existingRows.findIndex((row) => row[0] === messageId)
  const reviewRow = [
    messageId,
    message.getDate(),
    value(data.guestId),
    value(data.firstName),
    value(data.lastName),
    value(data.attendance),
    value(data.companions),
    value(data.dietary),
    value(data.usesBus),
    value(data.busPassengers),
    value(data.needsReturnTransport),
    value(data.returnTransportStop),
    value(data.returnTransportPassengers),
    value(data.message),
    value(data.guestIdentifier),
    message.getSubject(),
    message.getFrom(),
    message.getPlainBody(),
    "",
  ]

  if (existingIndex === -1) {
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, reviewRow.length).setValues([reviewRow])
  } else {
    sheet.getRange(existingIndex + 2, 1, 1, reviewRow.length).setValues([reviewRow])
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("No se ha recibido ningún cuerpo en la petición")
    }

    const data = JSON.parse(e.postData.contents)

    if (CONFIG.API_TOKEN && data.token !== CONFIG.API_TOKEN) {
      throw new Error("Token no válido")
    }

    const updated = upsertResponse(data, new Date())
    return jsonResponse({ ok: true, updated })
  } catch (error) {
    console.error(error)
    return jsonResponse({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

function upsertResponse(data, submittedAt) {
  const sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(CONFIG.SHEET_NAME)
  if (!sheet) {
    throw new Error(`No existe la pestaña ${CONFIG.SHEET_NAME}`)
  }

  ensureHeaders(sheet)

  const row = [
    submittedAt,
    value(data.guestId),
    value(data.firstName),
    value(data.lastName),
    value(data.attendance),
    value(data.companions),
    value(data.dietary),
    value(data.usesBus),
    value(data.busPassengers),
    value(data.needsReturnTransport),
    value(data.returnTransportStop),
    value(data.returnTransportPassengers),
    value(data.message),
    value(data.guestIdentifier),
  ]

  const guestId = String(data.guestId || "").trim()
  const existingRow = guestId ? findRowByGuestId(sheet, guestId) : null

  if (existingRow) {
    sheet.getRange(existingRow, 1, 1, row.length).setValues([row])
  } else {
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, row.length).setValues([row])
  }

  return Boolean(existingRow)
}

function ensureHeaders(sheet) {
  const firstCell = sheet.getRange(1, 1).getValue()
  if (!firstCell) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
    sheet.setFrozenRows(1)
  }
}

function findRowByGuestId(sheet, guestId) {
  const lastRow = sheet.getLastRow()
  if (lastRow < 2) return null

  const guestIds = sheet.getRange(2, 2, lastRow - 1, 1).getDisplayValues()
  const index = guestIds.findIndex((row) => String(row[0]).trim() === guestId)
  return index === -1 ? null : index + 2
}

function value(input) {
  if (input === null || input === undefined) return ""
  return String(input)
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON)
}
