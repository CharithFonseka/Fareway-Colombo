export function colomboBusinessDate(at: Date): Date {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Colombo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(at);
    const value = (name: string) => parts.find((part) => part.type === name)?.value;
    const year = value('year');
    const month = value('month');
    const day = value('day');
    if (!year || !month || !day) throw new Error('Cannot determine business date');
    return new Date(`${year}-${month}-${day}T00:00:00.000Z`);
}
