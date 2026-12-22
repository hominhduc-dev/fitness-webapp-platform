import { getLegalMetadata, LegalPage } from "@/components/legal/legal-page"

export async function generateMetadata() {
  return getLegalMetadata("privacy")
}

export default function PrivacyPolicyPage() {
  return <LegalPage kind="privacy" />
}
