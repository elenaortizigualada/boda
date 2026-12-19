"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SUMMARY_COOKIE, SUMMARY_PASSWORD } from "@/lib/summary-auth"

export async function loginSummary(formData: FormData) {
  const password = String(formData.get("password") || "")

  if (password !== SUMMARY_PASSWORD) {
    redirect("/resumen?error=1")
  }

  const cookieStore = await cookies()
  cookieStore.set(SUMMARY_COOKIE, "authenticated", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  })

  redirect("/resumen")
}
