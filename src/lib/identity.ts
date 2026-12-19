export interface Parent {
  id: number
  name: string
}
export let currentParent: Parent | null = null
export let familyProtected = false
export function identify(parent: Parent | null, enabled: boolean) {
  currentParent = parent ?? null
  familyProtected = enabled
  if (parent)
    try {
      sessionStorage.removeItem("babycare-trusted")
    } catch {
      /* Storage optional */
    }
}
