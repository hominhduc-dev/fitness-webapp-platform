"use client"

import type React from "react"

import { useEffect, useId, useState } from "react"
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle, Loader2, Mail, RotateCw } from "lucide-react"

import { useLocale } from "@/components/providers/locale-provider"
import { Button } from "@/components/ui/button"
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp"
import { Label } from "@/components/ui/label"

export interface OtpVerificationPanelProps {
  backLabel?: string
  description?: string
  destination: string
  error: string | null
  initialCooldownSeconds?: number
  isResending?: boolean
  isVerifying: boolean
  onBack?: () => void
  onChange: (value: string) => void
  onResend?: () => Promise<boolean> | boolean
  onSubmit: (code: string) => void | Promise<void>
  statusMessage?: string | null
  submitLabel?: string
  title?: string
  value: string
}

export function OtpVerificationPanel({
  backLabel,
  description,
  destination,
  error,
  initialCooldownSeconds = 60,
  isResending = false,
  isVerifying,
  onBack,
  onChange,
  onResend,
  onSubmit,
  statusMessage,
  submitLabel,
  title,
  value,
}: OtpVerificationPanelProps) {
  const { messages } = useLocale()
  const inputId = useId()
  const [cooldown, setCooldown] = useState(initialCooldownSeconds)

  useEffect(() => {
    if (cooldown <= 0) {
      return
    }

    const timer = window.setInterval(() => {
      setCooldown((current) => (current <= 1 ? 0 : current - 1))
    }, 1000)

    return () => window.clearInterval(timer)
  }, [cooldown])

  const handleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (isVerifying) {
      return
    }
    void onSubmit(value)
  }

  const handleResend = async () => {
    if (!onResend || isResending || cooldown > 0) {
      return
    }

    const sent = await onResend()
    if (sent) {
      setCooldown(initialCooldownSeconds)
    }
  }

  return (
    <form onSubmit={handleFormSubmit} className="space-y-4">
      <div className="space-y-1.5 text-center">
        <span
          aria-hidden="true"
          className="mx-auto mb-2 grid size-11 place-items-center rounded-full bg-primary-soft text-primary"
        >
          <Mail className="size-5" />
        </span>
        {title ? (
          <h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
        ) : null}
        <p className="text-sm leading-relaxed text-muted-foreground">
          {description ?? messages.auth.otpDescription}{" "}
          {destination ? <span className="font-medium text-foreground break-all">{destination}</span> : null}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor={inputId} className="sr-only">
          {messages.auth.otpCodeLabel}
        </Label>
        <InputOTP
          id={inputId}
          maxLength={6}
          value={value}
          onChange={onChange}
          onComplete={(code) => {
            if (!isVerifying && code.length === 6) {
              void onSubmit(code)
            }
          }}
          aria-label={messages.auth.otpCodeLabel}
          aria-invalid={Boolean(error)}
          disabled={isVerifying}
          autoFocus
        >
          <InputOTPGroup>
            <InputOTPSlot index={0} aria-invalid={Boolean(error)} />
            <InputOTPSlot index={1} aria-invalid={Boolean(error)} />
            <InputOTPSlot index={2} aria-invalid={Boolean(error)} />
          </InputOTPGroup>
          <InputOTPSeparator />
          <InputOTPGroup>
            <InputOTPSlot index={3} aria-invalid={Boolean(error)} />
            <InputOTPSlot index={4} aria-invalid={Boolean(error)} />
            <InputOTPSlot index={5} aria-invalid={Boolean(error)} />
          </InputOTPGroup>
        </InputOTP>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive-soft p-3"
        >
          <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-destructive-text" />
          <p className="text-sm text-destructive-text">{error}</p>
        </div>
      ) : null}

      {statusMessage && !error ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft p-3"
        >
          <CheckCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
          <p className="text-sm text-primary">{statusMessage}</p>
        </div>
      ) : null}

      <Button
        type="submit"
        className="h-11 w-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        disabled={isVerifying || value.length < 6}
      >
        {isVerifying ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {messages.auth.otpVerifying}
          </>
        ) : (
          <>
            {submitLabel ?? messages.auth.otpVerifyButton}
            <ArrowRight className="ml-2 h-4 w-4" />
          </>
        )}
      </Button>

      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            disabled={isVerifying}
            className="inline-flex min-h-10 items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            {backLabel ?? messages.auth.otpChangeEmail}
          </button>
        ) : (
          <span />
        )}

        {onResend ? (
          <button
            type="button"
            onClick={() => void handleResend()}
            disabled={isResending || isVerifying || cooldown > 0}
            className="inline-flex min-h-10 items-center gap-1.5 font-medium text-primary transition-colors hover:text-primary/80 disabled:text-muted-foreground disabled:opacity-70"
          >
            <RotateCw aria-hidden="true" className={isResending ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
            {isResending
              ? messages.auth.otpResending
              : cooldown > 0
                ? messages.auth.otpResendCooldown.replace("{seconds}", String(cooldown))
                : messages.auth.otpResendButton}
          </button>
        ) : null}
      </div>
    </form>
  )
}
