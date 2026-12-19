type OrderGroup = {
    customerType: string;
    source: string;
};

type CompletedOrder = OrderGroup & {
    turnaroundHours: number | null;
    completedLate: boolean;
};

export function calculateOrderStatistics(
    submitted: OrderGroup[],
    completed: CompletedOrder[],
) {
    const groups = new Map<string, {
        customerType: string;
        source: string;
        submittedCount: number;
        completedCount: number;
        lateCount: number;
        measuredCount: number;
        totalTurnaroundHours: number;
    }>();

    function getGroup(order: OrderGroup) {
        const key = `${order.customerType}:${order.source}`;

        let group = groups.get(key);

        if (!group) {
            group = {
                customerType: order.customerType,
                source: order.source,
                submittedCount: 0,
                completedCount: 0,
                lateCount: 0,
                measuredCount: 0,
                totalTurnaroundHours: 0,
            };

            groups.set(key, group);
        }

        return group;
    }

    for (const order of submitted) {
        getGroup(order).submittedCount++;
    }

    for (const order of completed) {
        const group = getGroup(order);

        group.completedCount++;

        if (order.completedLate) {
            group.lateCount++;
        }

        if (order.turnaroundHours !== null) {
            group.measuredCount++;
            group.totalTurnaroundHours += order.turnaroundHours;
        }
    }

    return [...groups.values()].map((group) => ({
        customerType: group.customerType,
        source: group.source,
        submittedCount: group.submittedCount,
        completedCount: group.completedCount,
        lateCount: group.lateCount,
        averageTurnaroundHours: group.measuredCount
            ? Number((
                group.totalTurnaroundHours /
                group.measuredCount
            ).toFixed(2))
            : null,
    }));
}