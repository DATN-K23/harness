import { globalSecretPatterns } from "../security-filter"

const RedactedPlaceholder = "<redacted>"

const defaultSecretPatterns = globalSecretPatterns()

const connectionUrlCredentials = /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^:@\s]+):([^@\s]+)@/g

const redactMatch = (value: string) => RedactedPlaceholder + (value.match(/\r\n|\r|\n/g) ?? []).join("")
const bearerCredentials = /\b(Bearer[ \t]+)[A-Za-z0-9._~+/=-]+/gi

export function redactSecrets(text: string, secrets: readonly string[] = []): string {
  if (!text) return text

  let result = text.replace(connectionUrlCredentials, (_match, protocol: string) => {
    return `${protocol}${RedactedPlaceholder}:${RedactedPlaceholder}@`
  })
  result = result.replace(bearerCredentials, (_match, prefix: string) => prefix + RedactedPlaceholder)

  for (const secret of secrets) {
    if (secret) result = result.replaceAll(secret, () => redactMatch(secret))
  }

  for (const pattern of defaultSecretPatterns) {
    result = result.replace(pattern, redactMatch)
  }

  return result
}
