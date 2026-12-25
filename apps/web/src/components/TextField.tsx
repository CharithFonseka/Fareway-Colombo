import { useId, type InputHTMLAttributes } from 'react'

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
    label: string
    hint?: string
    error?: string
}

export function TextField({
    label,
    hint,
    error,
    id,
    className = '',
    ...props
}: TextFieldProps) {
    const generatedId = useId()
    const fieldId = id ?? generatedId

    const describedBy = [
        props['aria-describedby'],
        hint && `${fieldId}-hint`,
        error && `${fieldId}-error`,
    ].filter(Boolean).join(' ')

    return (
        <div className="form-field">
            <label htmlFor={fieldId}>{label}</label>

            <input
                {...props}
                id={fieldId}
                className={`form-control ${className}`}
                aria-invalid={error ? true : props['aria-invalid']}
                aria-describedby={describedBy || undefined}
            />

            {hint && (
                <span id={`${fieldId}-hint`} className="field-hint">
                    {hint}
                </span>
            )}

            {error && (
                <span id={`${fieldId}-error`} className="field-error">
                    {error}
                </span>
            )}
        </div>
    )
}