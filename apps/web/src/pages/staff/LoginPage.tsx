import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/AuthProvider'
import { SessionStatus } from '../../auth/RequireStaff'
import { Button } from '../../components/Button'
import { TextField } from '../../components/TextField'
import logo from '../../assets/fairway-logo.png'
import laundryImage from '../../assets/laundry-login.png'

export function LoginPage() {
    const { state, signIn } = useAuth()
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)

    if (state.status === 'signed-in') return <Navigate to="/staff" replace />
    if (state.status !== 'signed-out') return <SessionStatus />

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (loading) return
        setError('')
        setLoading(true)

        try {
            await signIn(username.trim(), password)
        } catch (error) {
            if (error instanceof ApiError && error.status === 401) {
                setError('Invalid username or password.')
            } else if (error instanceof ApiError && error.status === 429) {
                setError('Too many login attempts. Try again in one minute.')
            } else if (error instanceof ApiError && error.status === 400) {
                setError('Please check your login details.')
            } else {
                setError('Unable to sign in. Check the server connection.')
            }
        } finally {
            setPassword('')
            setShowPassword(false)
            setLoading(false)
        }
    }

    return (
        <main className="login-page">
            <aside className="login-brand-panel">
                <div className="brand-lockup">
                    <img src={logo} alt="" className="brand-logo" />
                    <div className="brand-text">
                        <strong>Fairway Colombo</strong>
                        <span>Laundry management</span>
                    </div>
                </div>
                <section className="login-hero">
                    <h2>Laundry operations</h2>
                    <p>From pickup to delivery</p>
                    <img src={laundryImage} alt="Clean laundry and commercial washing machines" />
                </section>
                <p className="login-tagline">Simple, secure staff access.</p>
            </aside>
            <section className="login-form-panel">
                <div className="card login-card">
                    <h1>Sign in</h1>
                    <p>Use your staff credentials.</p>
                    <form onSubmit={handleSubmit} aria-busy={loading}>
                        <TextField
                            label="Username"
                            name="username"
                            placeholder="Enter username"
                            autoComplete="username"
                            value={username}
                            onChange={event => setUsername(event.target.value)}
                            minLength={3}
                            maxLength={80}
                            required
                            disabled={loading}
                        />
                        <div className="password-entry">
                            <TextField
                                label="Password"
                                name="password"
                                type={showPassword ? 'text' : 'password'}
                                placeholder="Enter password"
                                autoComplete="current-password"
                                value={password}
                                onChange={event => setPassword(event.target.value)}
                                maxLength={128}
                                required
                                disabled={loading}
                            />
                            <button type="button" className="password-toggle"
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                aria-pressed={showPassword} disabled={loading}
                                onClick={() => setShowPassword(value => !value)}>
                                {showPassword ? 'Hide' : 'Show'}
                            </button>
                        </div>
                        {error && <div className="error-message" role="alert">{error}</div>}
                        <Button type="submit" disabled={loading} className="full-width">
                            {loading ? 'Signing in…' : 'Sign in'}
                        </Button>
                    </form>
                    <p className="login-support">Need access? Contact Admin.</p>
                </div>
            </section>
        </main>
    )
}
