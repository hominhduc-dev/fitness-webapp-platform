import { ProgramTemplatesBrowser } from "@/components/workout/program-templates-browser"
import { requireAppSession } from "@/lib/auth/server"
import { fetchProgramTemplates } from "@/lib/fitness/api"

export const revalidate = 30

export default async function ProgramTemplatesPage() {
  const { accessToken } = await requireAppSession({ role: "trainee" })
  // A failed seed is not fatal: the client query fetches again and owns the
  // error state with its retry button.
  const initialData = await fetchProgramTemplates(accessToken).catch(() => undefined)

  return (
    <main className="mx-auto w-full max-w-5xl min-w-0 overflow-x-hidden px-4 pb-6 pt-page md:px-6">
      <ProgramTemplatesBrowser initialData={initialData} />
    </main>
  )
}
