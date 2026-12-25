import { Card } from '../components/Card'

export function HomePage() {
    return (
        <>
            <section className="welcome-section">
                <h1>Fareway Laundry Services</h1>
                <p>Scan your room or laundry counter QR code to start an order.</p>
            </section>

            <div className="service-grid">
                <Card title="Hotel Guests">
                    <p>
                        Scan the QR code in your room to place an order. Reopen it and enter your stay code to view your laundry.
                    </p>
                </Card>

                <Card title="Walk-in Customers">
                    <p>
                        Scan the laundry counter QR code and choose Walk-in laundry. Open the tracking link from your order confirmation to check progress.
                    </p>
                </Card>

                <Card title="Corporate Clients">
                    <p>
                        Scan the laundry counter QR code and choose Corporate laundry. Open the invoice link sent to your registered company email.
                    </p>
                </Card>
            </div>
        </>
    )
}
