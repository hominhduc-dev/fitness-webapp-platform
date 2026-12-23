"use client"

import type React from "react"

import { startTransition, useCallback, useEffect, useRef, useState } from "react"
import { Eye, EyeOff, Mail, Lock, User, ArrowRight, Loader2, X, AlertCircle, CheckCircle } from "lucide-react"
import Link from "next/link"

import { ForgotPasswordForm, type ForgotPasswordStep } from "@/components/auth/forgot-password-form"
import { OtpVerificationPanel } from "@/components/auth/otp-verification-panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BrandLogo } from "@/components/ui/brand-logo"
import { GoogleIcon } from "@/components/ui/brand-icons"
import { Checkbox } from "@/components/ui/checkbox"
import { useLocale } from "@/components/providers/locale-provider"
import {
  ApiError,
  loginRequest,
  registerRequest,
  resendSignupOtpRequest,
  verifySignupOtpRequest,
} from "@/lib/auth/api"
import type { AppRole } from "@/lib/auth/types"
import { getRoleLandingPath } from "@/lib/auth/roles"
import { getOptionalBrowserSupabaseClient } from "@/lib/supabase/client"
import { getAppBaseUrl, getSupabasePublicConfigError } from "@/lib/supabase/config"
import { trackRegistrationEvent } from "@/lib/analytics/registration"
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile"
import { cn } from "@/lib/utils"

interface AuthModalProps {
  defaultTab?: "login" | "register"
  onOpenChange: (open: boolean) => void
  open: boolean
  redirectToPath?: string | null
}

const REMEMBERED_IDENTIFIER_KEY = "yeahbuddy:remembered-identifier"

/**
 * When set, the Turnstile CAPTCHA widget is rendered in login/register forms.
 * Leave empty to disable CAPTCHA (e.g. local development).
 */
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ""

function sanitizeRedirectPath(path?: string | null) {
  if (!path || !path.startsWith("/")) {
    return null
  }

  return path
}

function createCallbackRedirect(nextPath?: string | null, coachEmailSignup = false) {
  const redirectUrl = new URL("/auth/callback", getAppBaseUrl())
  if (coachEmailSignup) {
    redirectUrl.searchParams.set("flow", "coach-email")
    return redirectUrl.toString()
  }
  const sanitizedPath = sanitizeRedirectPath(nextPath)

  if (sanitizedPath) {
    redirectUrl.searchParams.set("next", sanitizedPath)
  }

  return redirectUrl.toString()
}

export function AuthModal({ open, onOpenChange, defaultTab = "login", redirectToPath }: AuthModalProps) {
  const { locale, messages } = useLocale()
  const supabaseConfigError = getSupabasePublicConfigError()
  const isSupabaseConfigured = supabaseConfigError === null
  const [activeTab, setActiveTab] = useState<"login" | "register">(defaultTab)
  const [showLoginPassword, setShowLoginPassword] = useState(false)
  const [showRegisterPassword, setShowRegisterPassword] = useState(false)
  const [showRegisterConfirmPassword, setShowRegisterConfirmPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isResendingOtp, setIsResendingOtp] = useState(false)
  const [oauthLoadingProvider, setOauthLoadingProvider] = useState<"google" | "apple" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [feedbackRevision, setFeedbackRevision] = useState(0)
  const feedbackRef = useRef<HTMLDivElement | null>(null)
  const [loginIdentifier, setLoginIdentifier] = useState("")
  const [loginPassword, setLoginPassword] = useState("")
  const [rememberMe, setRememberMe] = useState(false)
  const [registerName, setRegisterName] = useState("")
  const [registerEmail, setRegisterEmail] = useState("")
  const [registerPassword, setRegisterPassword] = useState("")
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState("")
  const [registerRole, setRegisterRole] = useState<Exclude<AppRole, "admin">>("trainee")
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [pendingSignupOtp, setPendingSignupOtp] = useState<{
    email: string
    role: Exclude<AppRole, "admin">
  } | null>(null)
  const [signupOtpCode, setSignupOtpCode] = useState("")
  const [coachApprovalState, setCoachApprovalState] = useState<"email-confirmed" | "pending" | null>(null)
  const [forgotPasswordStep, setForgotPasswordStep] = useState<ForgotPasswordStep | null>(null)
  const finalRedirectPath = sanitizeRedirectPath(redirectToPath)

  // ---------- Turnstile CAPTCHA ----------
  const turnstileRef = useRef<TurnstileInstance | null>(null)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const captchaEnabled = TURNSTILE_SITE_KEY.length > 0

  const resetCaptcha = useCallback(() => {
    setCaptchaToken(null)
    turnstileRef.current?.reset()
  }, [])

  const onCaptchaSuccess = useCallback((token: string) => {
    setCaptchaToken(token)
  }, [])

  const onCaptchaExpire = useCallback(() => {
    setCaptchaToken(null)
  }, [])

  const showError = useCallback((message: string) => {
    setSuccess(null)
    setError(message)
    setFeedbackRevision((current) => current + 1)
  }, [])

  const showSuccess = useCallback((message: string) => {
    setError(null)
    setSuccess(message)
    setFeedbackRevision((current) => current + 1)
  }, [])

  useEffect(() => {
    if (feedbackRevision === 0 || (!error && !success)) {
      return
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches

    feedbackRef.current?.scrollIntoView?.({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "nearest",
    })
  }, [activeTab, error, feedbackRevision, success])

  useEffect(() => {
    setActiveTab(defaultTab)
    setPendingSignupOtp(null)
    setSignupOtpCode("")
    setCoachApprovalState(null)
    setForgotPasswordStep(null)
    setError(null)
    setSuccess(null)
  }, [defaultTab])

  useEffect(() => {
    if (open && activeTab === "register") {
      trackRegistrationEvent("form_view")
    }
  }, [activeTab, open])

  useEffect(() => {
    const rememberedIdentifier = window.localStorage.getItem(REMEMBERED_IDENTIFIER_KEY)

    if (!rememberedIdentifier) {
      return
    }

    startTransition(() => {
      setLoginIdentifier(rememberedIdentifier)
      setRememberMe(true)
    })
  }, [])

  function getSupabaseClientOrThrow() {
    const supabase = getOptionalBrowserSupabaseClient()

    if (!supabase) {
      throw new Error(supabaseConfigError ?? "Supabase browser client is unavailable.")
    }

    return supabase
  }

  async function applyBrowserSession(session?: {
    accessToken: string
    refreshToken: string
  } | null) {
    if (!session) {
      return
    }

    const supabase = getSupabaseClientOrThrow()
    const { error: sessionError } = await supabase.auth.setSession({
      access_token: session.accessToken,
      refresh_token: session.refreshToken,
    })

    if (sessionError) {
      throw sessionError
    }

    const {
      data: { session: currentSession },
      error: getSessionError,
    } = await supabase.auth.getSession()

    if (getSessionError) {
      throw getSessionError
    }

    if (!currentSession?.access_token) {
      throw new Error(messages.auth.backendMissingSession)
    }
  }

  async function finalizeAuthentication(
    role?: AppRole | null,
    session?: { accessToken: string; refreshToken: string } | null,
  ) {
    await applyBrowserSession(session)

    if (rememberMe) {
      window.localStorage.setItem(REMEMBERED_IDENTIFIER_KEY, loginIdentifier.trim())
    } else {
      window.localStorage.removeItem(REMEMBERED_IDENTIFIER_KEY)
    }

    window.location.replace(finalRedirectPath ?? getRoleLandingPath(role))
  }

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setSuccess(null)

    if (!isSupabaseConfigured) {
      showError(supabaseConfigError ?? messages.auth.supabaseNotConfigured)
      return
    }

    setIsLoading(true)

    try {
      const response = await loginRequest({
        captchaToken: captchaToken ?? undefined,
        identifier: loginIdentifier,
        password: loginPassword,
      })

      if (!response.session) {
        throw new Error(messages.auth.backendMissingSession)
      }

      showSuccess(messages.auth.loginSuccess)
      await finalizeAuthentication(response.profile?.role, response.session)
    } catch (rawError) {
      const message =
        rawError instanceof ApiError || rawError instanceof Error
          ? rawError.message
          : messages.auth.loginFailed
      showError(message)
    } finally {
      setIsLoading(false)
      resetCaptcha()
    }
  }

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setSuccess(null)
    trackRegistrationEvent("form_submit", { method: "email", role: registerRole })

    if (!isSupabaseConfigured) {
      showError(supabaseConfigError ?? messages.auth.supabaseNotConfigured)
      return
    }

    if (registerPassword.length < 6) {
      trackRegistrationEvent("form_error", { method: "email", role: registerRole })
      showError(messages.auth.passwordTooShort)
      return
    }

    if (registerPassword !== registerConfirmPassword) {
      trackRegistrationEvent("form_error", { method: "email", role: registerRole })
      showError(messages.auth.passwordMismatch)
      return
    }

    setIsLoading(true)
    let accountCreated = false

    try {
      const normalizedEmail = registerEmail.trim()
      const response = await registerRequest({
        captchaToken: captchaToken ?? undefined,
        email: normalizedEmail,
        name: registerName,
        password: registerPassword,
        redirectTo: createCallbackRedirect(finalRedirectPath, registerRole === "coach"),
        role: registerRole,
      })
      accountCreated = true

      trackRegistrationEvent("sign_up", {
        method: "email",
        email_confirmation_required: response.requiresApproval
          ? Boolean(response.requiresEmailConfirmation)
          : Boolean(response.requiresEmailConfirmation || !response.session),
        role: registerRole,
      })

      if (response.requiresEmailConfirmation) {
        setPendingSignupOtp({ email: normalizedEmail, role: registerRole })
        setSignupOtpCode("")
        setRegisterPassword("")
        setRegisterConfirmPassword("")
        return
      }

      if (response.requiresApproval) {
        setCoachApprovalState("pending")
        setRegisterPassword("")
        setRegisterConfirmPassword("")
        return
      }

      if (!response.session) {
        setPendingSignupOtp({ email: normalizedEmail, role: registerRole })
        setSignupOtpCode("")
        return
      }

      showSuccess(messages.auth.registerSuccess)
      await finalizeAuthentication(response.profile?.role, response.session)
    } catch (rawError) {
      if (!accountCreated) {
        trackRegistrationEvent("form_error", { method: "email", role: registerRole })
      }
      const message =
        rawError instanceof ApiError || rawError instanceof Error
          ? rawError.message
          : messages.auth.registerFailed
      showError(message)
    } finally {
      setIsLoading(false)
      resetCaptcha()
    }
  }

  const handleVerifySignupOtp = async (code: string) => {
    if (!pendingSignupOtp) {
      return
    }

    const trimmed = code.trim()
    if (trimmed.length < 6) {
      showError(messages.auth.otpIncomplete)
      return
    }

    setError(null)
    setSuccess(null)
    setIsLoading(true)

    try {
      const response = await verifySignupOtpRequest({
        email: pendingSignupOtp.email,
        token: trimmed,
      })

      if (response.requiresApproval) {
        setPendingSignupOtp(null)
        setSignupOtpCode("")
        setCoachApprovalState("email-confirmed")
        return
      }

      if (response.session) {
        showSuccess(messages.auth.registerSuccess)
        await finalizeAuthentication(response.profile?.role, response.session)
        return
      }

      setPendingSignupOtp(null)
      setSignupOtpCode("")
      setActiveTab("login")
      setLoginIdentifier(pendingSignupOtp.email)
      showSuccess(response.message ?? messages.auth.registerSuccess)
    } catch (rawError) {
      const message =
        rawError instanceof ApiError || rawError instanceof Error
          ? rawError.message
          : messages.auth.otpInvalidOrExpired
      showError(message)
    } finally {
      setIsLoading(false)
    }
  }

  const handleResendSignupOtp = async () => {
    if (!pendingSignupOtp) {
      return false
    }

    setError(null)
    setSuccess(null)
    setIsResendingOtp(true)

    try {
      await resendSignupOtpRequest({
        captchaToken: captchaToken ?? undefined,
        email: pendingSignupOtp.email,
      })
      showSuccess(messages.auth.otpResent)
      return true
    } catch (rawError) {
      const message =
        rawError instanceof ApiError || rawError instanceof Error
          ? rawError.message
          : messages.auth.registerFailed
      showError(message)
      return false
    } finally {
      setIsResendingOtp(false)
      resetCaptcha()
    }
  }

  const handleOAuthLogin = async (provider: "google" | "apple") => {
    setError(null)
    setSuccess(null)

    const supabase = getOptionalBrowserSupabaseClient()

    if (!supabase) {
      showError(supabaseConfigError ?? messages.auth.supabaseNotConfigured)
      return
    }

    setOauthLoadingProvider(provider)
    if (activeTab === "register") {
      trackRegistrationEvent("form_submit", { method: provider, role: registerRole })
    }

    const redirectTo = new URL(createCallbackRedirect(finalRedirectPath))
    if (activeTab === "register" && registerRole === "coach") {
      redirectTo.searchParams.set("role", "coach")
    }

    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      options: {
        redirectTo: redirectTo.toString(),
      },
      provider,
    })

    if (oauthError) {
      if (activeTab === "register") {
        trackRegistrationEvent("form_error", { method: provider, role: registerRole })
      }
      showError(oauthError.message)
      setOauthLoadingProvider(null)
    }
  }

  const handleTabChange = (value: string) => {
    setActiveTab(value as "login" | "register")
    setPendingSignupOtp(null)
    setSignupOtpCode("")
    setCoachApprovalState(null)
    setForgotPasswordStep(null)
    setError(null)
    setSuccess(null)
    resetCaptcha()
  }

  const renderOAuthButton = (provider: "google" | "apple", label: string, icon: React.ReactNode) => (
    <Button
      variant="outline"
      type="button"
      onClick={() => void handleOAuthLogin(provider)}
      disabled={isLoading || oauthLoadingProvider !== null || !isSupabaseConfigured}
      className="h-10 border-border bg-card text-sm hover:bg-card/80"
    >
      {oauthLoadingProvider === provider ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : icon}
      {label}
    </Button>
  )

  const renderRegisterRoleButton = (role: Exclude<AppRole, "admin">, label: string) => {
    const selected = registerRole === role

    return (
      <Button
        type="button"
        variant="outline"
        aria-pressed={selected}
        onClick={() => setRegisterRole(role)}
        className={cn(
          "h-10 justify-center gap-1.5 bg-card px-3 text-xs font-semibold transition-colors sm:h-11 sm:text-sm",
          selected
            ? "border-primary bg-primary-soft text-primary hover:bg-primary-soft"
            : "border-border text-muted-foreground hover:border-primary/40 hover:bg-card/80 hover:text-foreground",
        )}
      >
        <span className="truncate">{label}</span>
        {selected ? <CheckCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-primary sm:h-4 sm:w-4" /> : null}
      </Button>
    )
  }

  const renderStatusFeedback = () => {
    if (!error && !success) {
      return null
    }

    return (
      <div ref={feedbackRef} className="space-y-2 scroll-my-3">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2.5"
          >
            <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-destructive-text" />
            <p className="text-xs leading-snug text-destructive-text sm:text-sm">{error}</p>
          </div>
        )}
        {success && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft px-3 py-2.5"
          >
            <CheckCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
            <p className="text-xs leading-snug text-primary sm:text-sm">{success}</p>
          </div>
        )}
      </div>
    )
  }

  const renderAuthContent = () => {
    if (forgotPasswordStep) {
      return (
        <ForgotPasswordForm
          embedded
          initialIdentifier={loginIdentifier.trim()}
          onBackToLogin={() => {
            setForgotPasswordStep(null)
            setError(null)
            setSuccess(null)
          }}
          onCompleted={(completedIdentifier) => {
            setForgotPasswordStep(null)
            setActiveTab("login")
            if (completedIdentifier) {
              setLoginIdentifier(completedIdentifier)
            }
            setLoginPassword("")
            showSuccess(messages.auth.passwordUpdatedSignedOut)
          }}
          onStepChange={setForgotPasswordStep}
        />
      )
    }

    if (coachApprovalState) {
      const title =
        coachApprovalState === "email-confirmed"
          ? messages.auth.coachSignupEmailConfirmedTitle
          : messages.auth.coachSignupPendingTitle
      const copy =
        coachApprovalState === "email-confirmed"
          ? messages.auth.coachSignupEmailConfirmedCopy
          : messages.auth.coachSignupPendingCopy

      return (
        <div role="status" className="space-y-4 py-2 text-center">
          <span
            aria-hidden="true"
            className="mx-auto grid size-12 place-items-center rounded-full bg-primary-soft text-primary"
          >
            <CheckCircle className="size-6" />
          </span>
          <div className="space-y-1.5">
            <h3 className="text-lg font-semibold text-foreground">{title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{copy}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full"
            onClick={() => {
              setCoachApprovalState(null)
              setActiveTab("login")
              setLoginIdentifier(registerEmail.trim())
            }}
          >
            {messages.auth.login}
          </Button>
        </div>
      )
    }

    if (pendingSignupOtp) {
      return (
        <div className="py-1">
          <OtpVerificationPanel
            destination={pendingSignupOtp.email}
            description={
              pendingSignupOtp.role === "coach"
                ? messages.auth.coachSignupCheckEmailCopy
                : messages.auth.otpDescription
            }
            error={error}
            isResending={isResendingOtp}
            isVerifying={isLoading}
            onBack={() => {
              setPendingSignupOtp(null)
              setSignupOtpCode("")
              setError(null)
              setSuccess(null)
            }}
            onChange={(nextValue) => {
              setSignupOtpCode(nextValue)
              if (error) setError(null)
            }}
            onResend={handleResendSignupOtp}
            onSubmit={handleVerifySignupOtp}
            statusMessage={success}
            value={signupOtpCode}
          />
        </div>
      )
    }

    return (
      <>
        {!isSupabaseConfigured && (
          <div role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-warning/20 bg-warning-soft p-2.5">
            <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-warning-text" />
            <p className="text-xs text-warning-text sm:text-sm">{messages.auth.authDisabledConfig}</p>
          </div>
        )}

        <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="auth-theme-tabs mb-3 grid h-9 w-full grid-cols-2 rounded-full p-[3px] pointer-coarse:h-9 sm:mb-4 sm:h-10">
            <TabsTrigger
              value="login"
              className="auth-theme-tab rounded-full text-sm sm:text-base"
            >
              {messages.auth.login}
            </TabsTrigger>
            <TabsTrigger
              value="register"
              className="auth-theme-tab rounded-full text-sm sm:text-base"
            >
              {messages.auth.register}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="login" className="mt-0">
            <form onSubmit={handleLogin} className="space-y-3 sm:space-y-3.5">
              <div className="space-y-1 sm:space-y-1.5">
                <Label htmlFor="login-email" className="text-xs font-medium sm:text-sm">
                  {messages.auth.identifierLabel}
                </Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="login-email"
                    type="text"
                    placeholder={messages.auth.identifierPlaceholder}
                    value={loginIdentifier}
                    onChange={(event) => setLoginIdentifier(event.target.value)}
                    className="h-10 border-border bg-card pl-10 text-base focus:border-primary sm:text-sm"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1 sm:space-y-1.5">
                <Label htmlFor="login-password" className="text-xs font-medium sm:text-sm">
                  {messages.auth.passwordLabel}
                </Label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="login-password"
                    type={showLoginPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={loginPassword}
                    onChange={(event) => setLoginPassword(event.target.value)}
                    className="h-10 border-border bg-card pl-10 pr-10 text-base focus:border-primary sm:text-sm"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showLoginPassword ? messages.auth.hidePassword : messages.auth.showPassword}
                    onClick={() => setShowLoginPassword((current) => !current)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2">
                  <Checkbox id="remember" checked={rememberMe} onCheckedChange={(checked) => setRememberMe(Boolean(checked))} />
                  <Label htmlFor="remember" className="cursor-pointer text-xs font-normal sm:text-sm">
                    {messages.auth.rememberMe}
                  </Label>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null)
                    setSuccess(null)
                    setForgotPasswordStep("request")
                  }}
                  className="inline-flex min-h-9 items-center text-xs font-medium text-primary transition-colors hover:text-primary/80 hover:underline sm:text-sm"
                >
                  {messages.auth.forgotPassword}
                </button>
              </div>

              {captchaEnabled && (
                <div className="flex justify-center">
                  <Turnstile
                    ref={turnstileRef}
                    siteKey={TURNSTILE_SITE_KEY}
                    onSuccess={onCaptchaSuccess}
                    onExpire={onCaptchaExpire}
                    options={{ size: "flexible", theme: "auto" }}
                  />
                </div>
              )}

              {renderStatusFeedback()}

              <Button
                type="submit"
                className="h-11 w-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                disabled={isLoading || oauthLoadingProvider !== null || !isSupabaseConfigured || (captchaEnabled && !captchaToken)}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {messages.auth.processing}
                  </>
                ) : (
                  <>
                    {messages.auth.login}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>

              <div className="relative my-2.5">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-surface px-2 text-muted-foreground">{messages.auth.continueWith}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                {renderOAuthButton("google", "Google", <GoogleIcon className="mr-2 h-4 w-4" />)}
                {renderOAuthButton("apple", "Apple", <AppleIcon className="mr-2 h-4 w-4" />)}
              </div>
            </form>
          </TabsContent>

          <TabsContent value="register" className="mt-0">
            <form onSubmit={handleRegister} className="space-y-2.5 sm:space-y-3">
              <div
                className="grid grid-cols-2 gap-2"
                role="group"
                aria-label={messages.auth.registerRoleLabel}
              >
                {renderRegisterRoleButton("coach", messages.auth.registerAsCoach)}
                {renderRegisterRoleButton("trainee", messages.auth.registerAsClient)}
              </div>

              <div className="space-y-1">
                <Label htmlFor="register-name" className="text-xs font-medium sm:text-sm">
                  {messages.auth.fullName}
                </Label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="register-name"
                    type="text"
                    autoComplete="name"
                    placeholder={messages.auth.fullNamePlaceholder}
                    value={registerName}
                    onChange={(event) => setRegisterName(event.target.value)}
                    className="h-10 border-border bg-card pl-10 text-base focus:border-primary sm:text-sm"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="register-email" className="text-xs font-medium sm:text-sm">
                  {messages.auth.email}
                </Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="register-email"
                    type="email"
                    autoComplete="email"
                    placeholder={messages.auth.emailPlaceholder}
                    value={registerEmail}
                    onChange={(event) => setRegisterEmail(event.target.value)}
                    className="h-10 border-border bg-card pl-10 text-base focus:border-primary sm:text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="register-password" className="block truncate text-xs font-medium sm:text-sm">
                    {messages.auth.passwordLabel}
                  </Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-muted-foreground sm:block" />
                    <Input
                      id="register-password"
                      type={showRegisterPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="••••••••"
                      value={registerPassword}
                      onChange={(event) => setRegisterPassword(event.target.value)}
                      className="h-10 border-border bg-card pl-3 pr-9 text-base focus:border-primary sm:pl-9 sm:text-sm"
                      required
                    />
                    <button
                      type="button"
                      aria-label={showRegisterPassword ? messages.auth.hidePassword : messages.auth.showPassword}
                      onClick={() => setShowRegisterPassword((current) => !current)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {showRegisterPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="register-confirm-password" className="block truncate text-xs font-medium sm:text-sm">
                    {messages.auth.confirmPasswordLabel}
                  </Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-muted-foreground sm:block" />
                    <Input
                      id="register-confirm-password"
                      type={showRegisterConfirmPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="••••••••"
                      value={registerConfirmPassword}
                      onChange={(event) => setRegisterConfirmPassword(event.target.value)}
                      className="h-10 border-border bg-card pl-3 pr-9 text-base focus:border-primary sm:pl-9 sm:text-sm"
                      required
                    />
                    <button
                      type="button"
                      aria-label={showRegisterConfirmPassword ? messages.auth.hidePassword : messages.auth.showPassword}
                      onClick={() => setShowRegisterConfirmPassword((current) => !current)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {showRegisterConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2 pt-0.5">
                <Checkbox
                  id="terms"
                  checked={acceptTerms}
                  onCheckedChange={(checked) => setAcceptTerms(Boolean(checked))}
                  className="mt-0.5"
                />
                <p className="min-w-0 flex-1 text-xs leading-snug">
                  <label htmlFor="terms" className="cursor-pointer">{messages.auth.termsPrefix}</label>{" "}
                  <Link href={`/terms-of-service?lang=${locale}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    {messages.auth.terms}
                  </Link>{" "}
                  {messages.auth.and}{" "}
                  <Link href={`/privacy-policy?lang=${locale}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    {messages.auth.privacy}
                  </Link>
                </p>
              </div>

              {captchaEnabled && (
                <div className="flex justify-center">
                  <Turnstile
                    ref={turnstileRef}
                    siteKey={TURNSTILE_SITE_KEY}
                    onSuccess={onCaptchaSuccess}
                    onExpire={onCaptchaExpire}
                    options={{ size: "flexible", theme: "auto" }}
                  />
                </div>
              )}

              {renderStatusFeedback()}

              <Button
                type="submit"
                className="h-11 w-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                disabled={isLoading || oauthLoadingProvider !== null || !acceptTerms || !isSupabaseConfigured || (captchaEnabled && !captchaToken)}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {messages.auth.createAccountLoading}
                  </>
                ) : (
                  <>
                    {messages.auth.createAccount}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>

              <div className="relative my-2">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase">
                  <span className="bg-surface px-2 text-muted-foreground">{messages.auth.signUpWith}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                {renderOAuthButton("google", "Google", <GoogleIcon className="mr-2 h-4 w-4" />)}
                {renderOAuthButton("apple", "Apple", <AppleIcon className="mr-2 h-4 w-4" />)}
              </div>
            </form>
          </TabsContent>
        </Tabs>
      </>
    )
  }

  const modalTitle = forgotPasswordStep
    ? forgotPasswordStep === "otp"
      ? messages.auth.resetEmailSentTitle
      : forgotPasswordStep === "new-password"
        ? messages.auth.resetPasswordTitle
        : messages.auth.forgotPasswordTitle
    : pendingSignupOtp
      ? messages.auth.otpTitle
      : activeTab === "login"
        ? messages.auth.loginWelcome
        : messages.auth.registerWelcome

  const modalDescription = forgotPasswordStep
    ? forgotPasswordStep === "otp"
      ? messages.auth.resetEmailSentDescription
      : forgotPasswordStep === "new-password"
        ? messages.auth.resetPasswordDescription
        : messages.auth.forgotPasswordDescription
    : pendingSignupOtp
      ? messages.auth.otpDescription
      : activeTab === "login"
        ? messages.auth.loginDescription
        : messages.auth.registerDescription

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="auth-floating-panel !bottom-0 !left-0 !right-0 !top-auto !flex !h-auto !max-h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] !w-screen !max-w-none !translate-x-0 !translate-y-0 !flex-col !gap-0 !overflow-hidden !rounded-b-none !rounded-t-2xl !border-x-0 !border-b-0 !border-t !border-border !bg-background !p-0 sm:!bottom-auto sm:!left-[50%] sm:!right-auto sm:!top-[50%] sm:!h-auto sm:!max-h-[calc(100dvh-2rem)] sm:!w-full sm:!max-w-[425px] sm:!translate-x-[-50%] sm:!translate-y-[-50%] sm:!rounded-2xl sm:!border"
      >
        <div className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col overflow-hidden sm:max-w-none">
          <div className="relative shrink-0 bg-gradient-to-r from-primary/20 via-primary/10 to-transparent px-4 pb-2 pt-3 sm:px-6 sm:pb-3.5 sm:pt-5">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-primary/20 via-transparent to-transparent" />
            <DialogHeader className="relative gap-0 p-0 text-left">
              <div className="flex items-center justify-between">
                <BrandLogo markClassName="size-8 rounded-none sm:size-9" textClassName="text-base sm:text-lg" />
                <DialogClose asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full">
                    <X className="h-4 w-4" />
                  </Button>
                </DialogClose>
              </div>
              <DialogTitle className="mt-2 text-left text-base font-semibold leading-tight sm:mt-2.5 sm:text-xl">
                {modalTitle}
              </DialogTitle>
              <DialogDescription className="mt-0.5 hidden text-left text-sm text-muted-foreground sm:block">
                {modalDescription}
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="auth-modal-scroll min-h-0 flex-1 overscroll-contain overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 [-webkit-overflow-scrolling:touch] sm:px-6 sm:pb-5">
            {renderAuthContent()}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function AppleIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701z" />
    </svg>
  )
}
