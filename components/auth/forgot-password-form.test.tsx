import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

import { ForgotPasswordForm } from "./forgot-password-form"

const mocks = vi.hoisted(() => ({
  changePassword: vi.fn(),
  forgotPasswordRequest: vi.fn(),
  reloadToLogin: vi.fn(),
  setSession: vi.fn(),
  signOutEveryDevice: vi.fn(),
  verifyRecoveryOtpRequest: vi.fn(),
}))

vi.mock("@/lib/auth/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/api")>("@/lib/auth/api")

  return {
    ApiError: actual.ApiError,
    forgotPasswordRequest: mocks.forgotPasswordRequest,
    verifyRecoveryOtpRequest: mocks.verifyRecoveryOtpRequest,
  }
})
vi.mock("@/lib/auth/account-security", () => ({
  MIN_PASSWORD_LENGTH: 6,
  changePassword: mocks.changePassword,
  reloadToLogin: mocks.reloadToLogin,
  signOutEveryDevice: mocks.signOutEveryDevice,
}))
vi.mock("@/lib/supabase/client", () => ({
  getOptionalBrowserSupabaseClient: () => ({ auth: { setSession: mocks.setSession } }),
}))
vi.mock("@/lib/supabase/config", () => ({
  getAppBaseUrl: () => "https://yeahbuddy.test",
  getSupabasePublicConfigError: () => null,
}))
vi.mock("@/components/providers/locale-provider", async () => {
  const { getMessages } = await vi.importActual<typeof import("@/lib/i18n/messages")>("@/lib/i18n/messages")

  return { useLocale: () => ({ locale: "en", messages: getMessages("en"), setLocale: vi.fn() }) }
})

describe("ForgotPasswordForm", () => {
  beforeEach(() => {
    mocks.forgotPasswordRequest.mockReset().mockResolvedValue({ message: "sent", profile: null, session: null, user: null })
    mocks.verifyRecoveryOtpRequest.mockReset().mockResolvedValue({
      message: "verified",
      profile: null,
      session: { accessToken: "recovery-access", expiresAt: null, expiresIn: 3600, refreshToken: "recovery-refresh", tokenType: "bearer" },
      user: { email: "trainee@example.com", id: "user-1" },
    })
    mocks.setSession.mockReset().mockResolvedValue({ data: {}, error: null })
    mocks.changePassword.mockReset().mockResolvedValue(undefined)
    mocks.signOutEveryDevice.mockReset().mockResolvedValue(undefined)
    mocks.reloadToLogin.mockReset()
  })

  afterEach(cleanup)

  it("validates empty identifier before calling API", async () => {
    render(<ForgotPasswordForm />)

    fireEvent.click(screen.getByRole("button", { name: /Send verification code/ }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter your email, phone number, or username before requesting a password reset.",
    )
    expect(mocks.forgotPasswordRequest).not.toHaveBeenCalled()
  })

  it("walks through request -> 6-digit OTP verification -> new password update", async () => {
    render(<ForgotPasswordForm initialIdentifier="trainee@example.com" />)

    fireEvent.click(screen.getByRole("button", { name: /Send verification code/ }))

    await waitFor(() =>
      expect(mocks.forgotPasswordRequest).toHaveBeenCalledWith(
        expect.objectContaining({ identifier: "trainee@example.com" }),
      ),
    )

    const otpInput = await screen.findByLabelText("6-digit verification code")
    expect(otpInput).toHaveAttribute("inputmode", "numeric")
    expect(otpInput).toHaveAttribute("autocomplete", "one-time-code")
    expect(document.querySelectorAll('[data-slot="input-otp-slot"]')).toHaveLength(6)
    expect(document.querySelectorAll('[data-slot="input-otp-separator"]')).toHaveLength(1)

    fireEvent.change(otpInput, { target: { value: "019283" } })

    await waitFor(() =>
      expect(mocks.verifyRecoveryOtpRequest).toHaveBeenCalledWith({
        identifier: "trainee@example.com",
        token: "019283",
      }),
    )
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: "recovery-access",
      refresh_token: "recovery-refresh",
    })

    const newPasswordInput = await screen.findByLabelText("New password")
    const confirmPasswordInput = screen.getByLabelText("Confirm new password")

    fireEvent.change(newPasswordInput, { target: { value: "newpass123" } })
    fireEvent.change(confirmPasswordInput, { target: { value: "mismatch123" } })
    fireEvent.click(screen.getByRole("button", { name: "Update password" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The password confirmation does not match.")

    fireEvent.change(confirmPasswordInput, { target: { value: "newpass123" } })
    fireEvent.click(screen.getByRole("button", { name: "Update password" }))

    await waitFor(() => expect(mocks.changePassword).toHaveBeenCalledWith({ newPassword: "newpass123" }))
    expect(mocks.signOutEveryDevice).toHaveBeenCalled()
    expect(mocks.reloadToLogin).toHaveBeenCalledWith(1800)
    expect(await screen.findByRole("status")).toHaveTextContent(/Signing you out of every device/)
  })
})
