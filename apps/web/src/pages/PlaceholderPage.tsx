import { Link } from 'react-router-dom'
import { Card } from '../components/Card'

type PlaceholderPageProps = {
    title: string
    description: string
}

export function PlaceholderPage({
    title,
    description,
}: PlaceholderPageProps) {
    return (
        <div className="centered-page">
            <Card title={title}>
                <p>{description}</p>

                <Link
                    to="/"
                    className="button button--secondary"
                >
                    Return Home
                </Link>
            </Card>
        </div>
    )
}
