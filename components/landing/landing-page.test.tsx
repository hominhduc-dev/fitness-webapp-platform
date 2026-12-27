import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/providers/locale-provider"
import { locales } from "@/lib/i18n/config"
import { getMessages } from "@/lib/i18n/messages"
import { LandingPage } from "./landing-page"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/components/auth/auth-modal-launcher", () => ({ AuthModalLauncher: () => null }))

it.each(locales)("renders localized public links in the %s landing HTML", (locale) => {
  const html = renderToStaticMarkup(
    <LocaleProvider initialLocale={locale}>
      <LandingPage />
    </LocaleProvider>,
  )
  const page = new DOMParser().parseFromString(html, "text/html")
  const copy = getMessages(locale).landing
  expect(page.querySelectorAll("h1")).toHaveLength(1)
  expect(page.querySelector("h1")?.textContent).toContain(copy.heroMutedTitle)
  const links = Array.from(page.links, (link) => [link.getAttribute("href"), link.textContent])
  expect(links).toContainEqual([`/?lang=${locale}&auth=register`, copy.primaryCta])
  expect(links).toContainEqual([`/?lang=${locale}&auth=login`, copy.signIn])
  expect(page.querySelector("main button")?.textContent).toContain(copy.watchFilm)
  expect(page.querySelector('source[src*="film"]')).toBeNull()
  for (const link of page.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    expect(page.getElementById(link.hash.slice(1))).not.toBeNull()
  }
  expect(page.querySelector("main")?.textContent).toContain(copy.heroCopy)
  for (const [path, label] of [
    ["/install", copy.install],
    ["/privacy-policy", copy.privacy],
    ["/terms-of-service", copy.terms],
    ["/coach-signup", copy.coachSignupCta],
  ]) {
    expect(page.querySelector(`a[href="${path}?lang=${locale}"]`)?.textContent).toBe(label)
  }
})
