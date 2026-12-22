import { getLegalMetadata, LegalPage } from "@/components/legal/legal-page"

export async function generateMetadata() {
  return getLegalMetadata("terms")
}

export default function TermsOfServicePage() {
  return <LegalPage kind="terms" />
}
