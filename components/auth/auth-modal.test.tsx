import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

import { AuthModal } from "./auth-modal"

const api = vi.hoisted(() => ({
  forgotPasswordRequest: vi.fn(),
  registerRequest: vi.fn(),
  resendSignupOtpRequest: vi.fn(),
  signInWithOAuth: vi.fn(),
  verifyRecoveryOtpRequest: vi.fn(),
  verifySignupOtpRequest: vi.fn(),
}))

vi.mock("@/lib/auth/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/api")>("@/lib/auth/api")

  return {
    ApiError: actual.ApiError,
    forgotPasswordRequest: api.forgotPasswordRequest,
    loginRequest: vi.fn(),
    registerRequest: api.registerRequest,
    resendSignupOtpRequest: api.resendSignupOtpRequest,
    verifyRecoveryOtpRequest: api.verifyRecoveryOtpRequest,
    verifySignupOtpRequest: api.verifySignupOtpRequest,
  }
})
vi.mock("@/lib/analytics/registration", () => ({ trackRegistrationEvent: vi.fn() }))
vi.mock("@/lib/supabase/client", () => ({
  getOptionalBrowserSupabaseClient: () => ({ auth: { signInWithOAuth: api.signInWithOAuth } }),
}))
vi.mock("@/lib/supabase/config", () => ({
  getAppBaseUrl: () => "https://yeahbuddy.test",
  getSupabasePublicConfigError: () => null,
}))
vi.mock("@/components/providers/locale-provider", async () => {
  const { getMessages } = await vi.importActual<typeof import("@/lib/i18n/messages")>("@/lib/i18n/messages")

  return { useLocale: () => ({ locale: "en", messages: getMessages("en"), setLocale: vi.fn() }) }
})

function renderRegisterModal() {
  render(<AuthModal defaultTab="register" onOpenChange={vi.fn()} open />)
}

function fillRegisterForm() {
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Coach Minh" } })
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "coach@example.com" } })
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } })
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "password123" } })
  fireEvent.click(screen.getByRole("checkbox"))
}

describe("AuthModal", () => {
  beforeEach(() => {
    api.signInWithOAuth.mockReset().mockResolvedValue({ data: {}, error: null })
    api.registerRequest.mockReset().mockResolvedValue({
      message: "pending",
      profile: null,
      requiresApproval: true,
      requiresEmailConfirmation: false,
      session: null,
      user: null,
    })
    api.verifySignupOtpRequest.mockReset().mockResolvedValue({
      message: "verified",
      profile: null,
      requiresApproval: true,
      session: null,
      user: null,
    })
    api.resendSignupOtpRequest.mockReset().mockResolvedValue({
      message: "resent",
      profile: null,
      session: null,
      user: null,
    })
    api.forgotPasswordRequest.mockReset().mockResolvedValue({
      message: "sent",
      profile: null,
      session: null,
      user: null,
    })
  })

  afterEach(cleanup)

  it("lets a signup choose coach and sends that role to the API", async () => {
    renderRegisterModal()

    expect(screen.getByRole("button", { name: /I'm a Client/ })).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(screen.getByRole("button", { name: /I'm a Coach/ }))
    fillRegisterForm()
    fireEvent.click(screen.getByRole("button", { name: /Create free account/ }))

    await waitFor(() => expect(api.registerRequest).toHaveBeenCalled())
    expect(api.registerRequest).toHaveBeenCalledWith(expect.objectContaining({
      email: "coach@example.com",
      name: "Coach Minh",
      role: "coach",
    }))
    expect(screen.getByRole("status")).toBeInTheDocument()
  })

  it("shows 6-digit OTP verification step when email confirmation is required", async () => {
    api.registerRequest.mockResolvedValue({
      message: "confirm",
      profile: null,
      requiresApproval: true,
      requiresEmailConfirmation: true,
      session: null,
      user: null,
    })

    renderRegisterModal()
    fireEvent.click(screen.getByRole("button", { name: /I'm a Coach/ }))
    fillRegisterForm()
    fireEvent.click(screen.getByRole("button", { name: /Create free account/ }))

    const otpInput = await screen.findByLabelText("6-digit verification code")
    expect(otpInput).toHaveAttribute("inputmode", "numeric")
    expect(otpInput).toHaveAttribute("autocomplete", "one-time-code")
    expect(document.querySelectorAll('[data-slot="input-otp-slot"]')).toHaveLength(6)
    expect(document.querySelectorAll('[data-slot="input-otp-separator"]')).toHaveLength(1)

    fireEvent.change(otpInput, { target: { value: "123456" } })

    await waitFor(() =>
      expect(api.verifySignupOtpRequest).toHaveBeenCalledWith({
        email: "coach@example.com",
        token: "123456",
      }),
    )
    expect(await screen.findByText("Email confirmed")).toBeInTheDocument()
  })

  it("renders register validation errors inline right above the submit button and scrolls them into view", async () => {
    const scrollIntoView = vi.fn()
    const originalScrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoView

    try {
      renderRegisterModal()

      fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Test User" } })
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.com" } })
      fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } })
      fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "different123" } })
      fireEvent.click(screen.getByRole("checkbox"))

      const submitButton = screen.getByRole("button", { name: /Create free account/ })
      fireEvent.click(submitButton)

      const alert = await screen.findByRole("alert")
      expect(alert).toHaveTextContent("The password confirmation does not match.")
      expect(submitButton.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
      expect(alert.closest("form")).toBe(submitButton.closest("form"))
      expect(scrollIntoView).toHaveBeenCalledTimes(1)

      fireEvent.click(submitButton)
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(2))
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView
    }
  })

  it("opens the 3-step OTP forgot password flow inline inside AuthModal and preserves typed identifier", async () => {
    render(<AuthModal defaultTab="login" onOpenChange={vi.fn()} open />)

    fireEvent.change(screen.getByLabelText("Email, phone number, or username"), {
      target: { value: "trainee@example.com" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }))

    expect(screen.getByRole("heading", { name: "Forgot password" })).toBeInTheDocument()
    expect(screen.getByLabelText("Email, phone number, or username")).toHaveValue("trainee@example.com")

    fireEvent.click(screen.getByRole("button", { name: /Send verification code/ }))
    await waitFor(() =>
      expect(api.forgotPasswordRequest).toHaveBeenCalledWith(
        expect.objectContaining({ identifier: "trainee@example.com" }),
      ),
    )

    expect(await screen.findByLabelText("6-digit verification code")).toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot="input-otp-slot"]')).toHaveLength(6)
    expect(document.querySelectorAll('[data-slot="input-otp-separator"]')).toHaveLength(1)

    fireEvent.click(screen.getByRole("button", { name: /Use a different account/ }))
    fireEvent.click(screen.getByRole("button", { name: /Go to sign in/ }))
    expect(screen.getByRole("heading", { name: "Welcome back!" })).toBeInTheDocument()
  })

  it("provides accessible labels for password visibility toggles on both tabs", () => {
    const { rerender } = render(<AuthModal defaultTab="login" onOpenChange={vi.fn()} open />)
    expect(screen.getAllByRole("button", { name: "Show password" })).toHaveLength(1)

    rerender(<AuthModal defaultTab="register" onOpenChange={vi.fn()} open />)
    expect(screen.getAllByRole("button", { name: "Show password" })).toHaveLength(2)
  })
})
