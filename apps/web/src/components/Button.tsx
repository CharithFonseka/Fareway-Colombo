import type { ButtonHTMLAttributes } from 'react'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger'
}

export function Button({
    variant = 'primary',
    className = '',
    type = 'button',
    children,
    ...props
}: ButtonProps) {
    return (
        <button
            {...props}
            type={type}
            className={`button button--${variant} ${className}`}
        >
            {children}
        </button>
    )
}
