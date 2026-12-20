import { Card } from '../../components/Card'

export function StaffModulePage({
    title,
}: {
    title: string
}) {
    return (
        <Card title={title}>
            <p>This module is under development.</p>
        </Card>
    )
}
