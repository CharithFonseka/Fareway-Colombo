import { Link } from 'react-router-dom'
import { Card } from '../components/Card'

export function HomePage() {
    return (
        <>
            <section className="welcome-section">
                <h1>Fareway Laundry Services</h1>
                <p>Select your laundry service to get started.</p>
            </section>

            <div className="service-grid">
                <Card title="Hotel Guests">
                    <p>
                        Request laundry services during your hotel stay.
                    </p>
                    <Link
                        to="/guest/order"
                        className="button button--primary"
                    >
                        Guest Laundry
                    </Link>
                </Card>

                <Card title="Walk-in Customers">
                    <p>
                        Submit laundry orders and track their progress.
                    </p>
                    <Link
                        to="/walk-in/order"
                        className="button button--primary"
                    >
                        Walk-in Laundry
                    </Link>
                </Card>

                <Card title="Corporate Clients">
                    <p>
                        Access laundry services for your organisation.
                    </p>
                    <Link
                        to="/corporate/order"
                        className="button button--primary"
                    >
                        Corporate Laundry
                    </Link>
                </Card>
            </div>
        </>
    )
}
