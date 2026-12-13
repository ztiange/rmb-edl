import { accessctlRenderers } from './capabilities/accessctl/renderers.tsx'
import { capabilityId as accessctlId } from './capabilities/accessctl/schema.ts'
import { capabilityId as advanceId } from './capabilities/advance/schema.ts'
import { advanceRenderers } from './capabilities/advance/renderers.tsx'
import { organizationRenderers } from './capabilities/organization/renderers.tsx'
import { capabilityId as organizationId } from './capabilities/organization/schema.ts'

export default {
  [advanceId]: advanceRenderers,
  [organizationId]: organizationRenderers,
  [accessctlId]: accessctlRenderers,
}
