export type AvailableService = { itemTypeId: string; serviceTypeId: string }

// Internal hotel laundry is non-billable and uses the full active catalog.
export function servicesByItem(pairs: AvailableService[]) {
    const result = new Map<string, Set<string>>()
    for (const { itemTypeId, serviceTypeId } of pairs) {
        const ids = result.get(itemTypeId) ?? new Set<string>()
        ids.add(serviceTypeId)
        result.set(itemTypeId, ids)
    }
    return result
}
