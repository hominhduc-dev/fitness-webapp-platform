"use client"

import type React from "react"

import { useCallback, useRef, useState } from "react"
import Link from "next/link"
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react"
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile"

import { OtpVerificationPanel } from "@/components/auth/otp-verification-panel"
import { LanguageToggle } from "@/components/layout/language-toggle"
import { useLocale } from "@/components/providers/locale-provider"
import { BrandLogo } from "@/components/ui/brand-logo"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  changePassword,
  MIN_PASSWORD_LENGTH,
  reloadToLogin,
  signOutEveryDevice,
} from "@/lib/auth/account-security"
import { ApiError, forgotPasswordRequest, verifyRecoveryOtpRequest } from "@/lib/auth/api"
import { getOptionalBrowserSupabaseClient } from "@/lib/supabase/client"
import { getAppBaseUrl, getSupabasePublicConfigError } from "@/lib/supabase/config"

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ""

export type ForgotPasswordStep = "request" | "otp" | "new-password"

export interface ForgotPasswordFormProps {
  /** Render directly inside AuthModal without the standalone page header/card chrome. */
  embedded?: boolean
  initialIdentifier?: string
  onBackToLogin?: () => void
  onCompleted?: (identifier: string) => void
  onStepChange?: (step: ForgotPasswordStep) => void
}

function createResetCallbackUrl() {
  const redirectUrl = new URL("/auth/callback", getAppBaseUrl())
  redirectUrl.searchParams.set("next", "/reset-password")
  return redirectUrl.toString()
}

export function ForgotPasswordForm({
  embedded = false,
  initialIdentifier = "",
  onBackToLogin,
  onCompleted,
  onStepChange,
}: ForgotPasswordFormProps) {
  const { locale, messages } = useLocale()
  const supabaseConfigError = getSupabasePublicConfigError()
  const isSupabaseConfigured = supabaseConfigError === null
  const [step, setStep] = useState<ForgotPasswordStep>("request")
  const [identifier, setIdentifier] = useState(initialIdentifier)
  const [otpCode, setOtpCode] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [passwordUpdated, setPasswordUpdated] = useState(false)
  const turnstileRef = useRef<TurnstileInstance | null>(null)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const captchaEnabled = TURNSTILE_SITE_KEY.length > 0

  const loginHref = `/?lang=${locale}&auth=login`
  const homeHref = `/?lang=${locale}`

  const updateStep = useCallback(
    (nextStep: ForgotPasswordStep) => {
      setStep(nextStep)
      onStepChange?.(nextStep)
    },
    [onStepChange],
  )

  const resetCaptcha = useCallback(() => {
    setCaptchaToken(null)
    turnstileRef.current?.reset()
  }, [])

  const handleRequestOtp = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setStatusMessage(null)

    if (!isSupabaseConfigured) {
      setError(supabaseConfigError ?? messages.auth.supabaseNotConfigured)
      return
    }

    const targetIdentifier = identifier.trim()

    if (!targetIdentifier) {
      setError(messages.auth.missingResetIdentifier)
      return
    }

    setIsSubmitting(true)

    try {
      await forgotPasswordRequest({
        captchaToken: captchaToken ?? undefined,
        identifier: targetIdentifier,
        redirectTo: createResetCallbackUrl(),
      })
      setOtpCode("")
      updateStep("otp")
    } catch (rawError) {
      const message =
        rawError instanceof ApiError || rawError instanceof Error
          ? rawError.message
          : messages.auth.resetEmailFailed
      setError(message)
    } finally {
      setIsSubmitting(false)
      resetCaptcha()
    }
  }

  const handleResendOtp = async () => {
    setError(null)
    setStatusMessage(null)
    setIsResending(true)

    try {
      await forgotPasswordRequest({
        captchaToken: captchaToken ?? undefined,
        identifier: identifier.trim(),
        redirectTo: createResetCallbackUrl(),
      })
      setStatusMessage(messages.auth.otpResent)
      return true
    } catch (rawError) {
      const message =
        rawError instanceof ApiError || rawError instanceof Error
          ? rawError.message
          : messages.auth.resetEmailFailed
      setError(message)
      return false
    } finally {
      setIsResending(false)
      resetCaptcha()
    }
  }

  const handleVerifyRecoveryOtp = async (code: string) => {
    const trimmed = code.trim()
    if (trimmed.length < 6) {
      setError(messages.auth.otpIncomplete)
      return
    }

    const supabase = getOptionalBrowserSupabaseClient()
    if (!supabase) {
      setError(supabaseConfigError ?? messages.auth.supabaseNotConfigured)
      return
    }

    setError(null)
    setStatusMessage(null)
    setIsSubmitting(true)

    try {
      const response = await verifyRecoveryOtpRequest({
        identifier: identifier.trim(),
        token: trimmed,
      })

      if (!response.session) {
        throw new Error(messages.auth.backendMissingSession)
      }

      const { error: sessionError } = await supabase.auth.setSession({
        access_token: response.session.accessToken,
        refresh_token: response.session.refreshToken,
      })

      if (sessionError) {
        throw sessionError
      }

      setOtpCode("")
      updateStep("new-password")
    } catch (rawError) {
      const message =
        rawError instanceof ApiError || rawError instanceof Error
          ? rawError.message
          : messages.auth.otpInvalidOrExpired
      setError(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleUpdatePassword = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setStatusMessage(null)

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(messages.auth.passwordTooShort)
      return
    }

    if (newPassword !== confirmPassword) {
      setError(messages.auth.passwordMismatch)
      return
    }

    setIsSubmitting(true)

    try {
      await changePassword({ newPassword })
      await signOutEveryDevice()
      setPasswordUpdated(true)
      setStatusMessage(messages.auth.passwordUpdatedSignedOut)
      if (onCompleted) {
        onCompleted(identifier.trim())
      } else {
        reloadToLogin(1800)
      }
    } catch (rawError) {
      const message =
        rawError instanceof Error ? rawError.message : messages.auth.passwordUpdateFailed
      setError(message)
      setIsSubmitting(false)
    }
  }

  const renderBackToLoginControl = () =>
    onBackToLogin ? (
      <button
        type="button"
        onClick={onBackToLogin}
        disabled={isSubmitting}
        className="inline-flex min-h-10 items-center justify-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {messages.auth.backToLogin}
      </button>
    ) : (
      <Link
        href={loginHref}
        className="inline-flex min-h-11 items-center justify-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {messages.auth.backToLogin}
      </Link>
    )

  const content =
    step === "otp" ? (
      <OtpVerificationPanel
        title={embedded ? undefined : messages.auth.resetEmailSentTitle}
        description={messages.auth.resetEmailSentDescription}
        destination={identifier.trim()}
        error={error}
        isResending={isResending}
        isVerifying={isSubmitting}
        backLabel={messages.auth.sendAnotherResetLink}
        onBack={() => {
          updateStep("request")
          setOtpCode("")
          setError(null)
          setStatusMessage(null)
        }}
        onChange={(nextValue) => {
          setOtpCode(nextValue)
          if (error) setError(null)
        }}
        onResend={handleResendOtp}
        onSubmit={handleVerifyRecoveryOtp}
        statusMessage={statusMessage}
        value={otpCode}
      />
    ) : step === "new-password" ? (
      <div>
        {!embedded ? (
          <div className="mb-5 space-y-1.5">
            <h1 className="text-xl font-semibold tracking-[-0.01em] text-foreground sm:text-2xl">
              {messages.auth.resetPasswordTitle}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {messages.auth.resetPasswordDescription}
            </p>
          </div>
        ) : (
          <p className="mb-3 text-xs leading-relaxed text-muted-foreground sm:text-sm">
            {messages.auth.resetPasswordDescription}
          </p>
        )}

        <form onSubmit={handleUpdatePassword} className="space-y-3.5">
          <div className="space-y-1 sm:space-y-1.5">
            <Label htmlFor="recovery-new-password" className="text-xs font-medium sm:text-sm">
              {messages.auth.newPassword}
            </Label>
            <div className="relative">
              <Lock
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="recovery-new-password"
                type={showNewPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="••••••••"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className="h-10 border-border bg-card pl-10 pr-10 text-base focus:border-primary sm:text-sm"
                required
              />
              <button
                type="button"
                aria-label={showNewPassword ? messages.auth.hidePassword : messages.auth.showPassword}
                onClick={() => setShowNewPassword((current) => !current)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground transition-colors hover:text-foreground"
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1 sm:space-y-1.5">
            <Label htmlFor="recovery-confirm-password" className="text-xs font-medium sm:text-sm">
              {messages.auth.confirmNewPassword}
            </Label>
            <div className="relative">
              <Lock
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="recovery-confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="h-10 border-border bg-card pl-10 pr-10 text-base focus:border-primary sm:text-sm"
                required
              />
              <button
                type="button"
                aria-label={showConfirmPassword ? messages.auth.hidePassword : messages.auth.showPassword}
                onClick={() => setShowConfirmPassword((current) => !current)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground transition-colors hover:text-foreground"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">{messages.auth.signOutAllDevicesNote}</p>

          {error ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2.5"
            >
              <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-destructive-text" />
              <p className="text-xs leading-snug text-destructive-text sm:text-sm">{error}</p>
            </div>
          ) : null}

          {statusMessage ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft px-3 py-2.5"
            >
              <CheckCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
              <p className="text-xs leading-snug text-primary sm:text-sm">{statusMessage}</p>
            </div>
          ) : null}

          <Button
            type="submit"
            className="h-11 w-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            disabled={isSubmitting || passwordUpdated}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {messages.auth.updatingPassword}
              </>
            ) : (
              messages.auth.updatePassword
            )}
          </Button>
        </form>
      </div>
    ) : (
      <div>
        {!embedded ? (
          <div className="mb-5 space-y-1.5">
            <h1 className="text-xl font-semibold tracking-[-0.01em] text-foreground sm:text-2xl">
              {messages.auth.forgotPasswordTitle}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {messages.auth.forgotPasswordDescription}
            </p>
          </div>
        ) : (
          <p className="mb-3.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
            {messages.auth.forgotPasswordDescription}
          </p>
        )}

        {!isSupabaseConfigured ? (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-lg border border-warning/20 bg-warning-soft p-3"
          >
            <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-warning-text" />
            <p className="text-xs text-warning-text sm:text-sm">{messages.auth.forgotPasswordConfigMissing}</p>
          </div>
        ) : null}

        <form onSubmit={handleRequestOtp} noValidate className="space-y-3.5">
          <div className="space-y-1 sm:space-y-1.5">
            <Label htmlFor="forgot-identifier" className="text-xs font-medium sm:text-sm">
              {messages.auth.identifierLabel}
            </Label>
            <div className="relative">
              <Mail
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="forgot-identifier"
                type="text"
                autoComplete="username"
                placeholder={messages.auth.identifierPlaceholder}
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                className="h-10 border-border bg-card pl-10 text-base focus:border-primary sm:text-sm"
                required
              />
            </div>
          </div>

          {captchaEnabled ? (
            <div className="flex justify-center">
              <Turnstile
                ref={turnstileRef}
                siteKey={TURNSTILE_SITE_KEY}
                onSuccess={setCaptchaToken}
                onExpire={() => setCaptchaToken(null)}
                options={{ size: "flexible", theme: "auto" }}
              />
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2.5"
            >
              <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-destructive-text" />
              <p className="text-xs leading-snug text-destructive-text sm:text-sm">{error}</p>
            </div>
          ) : null}

          <Button
            type="submit"
            className="h-11 w-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            disabled={isSubmitting || !isSupabaseConfigured || (captchaEnabled && !captchaToken)}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {messages.auth.sendingResetLink}
              </>
            ) : (
              <>
                {messages.auth.sendResetLink}
                <ArrowRight className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        </form>

        <div className="mt-3.5 text-center">{renderBackToLoginControl()}</div>
      </div>
    )

  if (embedded) {
    return <div className="py-1">{content}</div>
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Link href={homeHref} className="inline-flex min-h-11 items-center">
          <BrandLogo markClassName="size-9 rounded-none sm:size-10" textClassName="text-lg sm:text-xl" />
        </Link>
        <LanguageToggle syncLanguageQuery />
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">{content}</div>
    </div>
  )
}
