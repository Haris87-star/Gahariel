import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

interface BaseFieldProps {
  label: string;
  helperText?: string;
  errorText?: string;
}

export interface InputFieldProps
  extends InputHTMLAttributes<HTMLInputElement>,
    BaseFieldProps {}

export const InputField = forwardRef<HTMLInputElement, InputFieldProps>(function InputField(
  { label, helperText, errorText, id, className = '', ...props },
  ref,
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const helperId = `${fieldId}-helper`;
  const errorId = `${fieldId}-error`;
  const describedBy = [helperText ? helperId : null, errorText ? errorId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-[15px] font-medium text-[#F1EDE6]">
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        aria-invalid={Boolean(errorText) || undefined}
        aria-describedby={describedBy || undefined}
        className={`min-h-[48px] w-full rounded-[6px] border bg-[#17181B] px-3.5 py-2.5 text-base text-[#F1EDE6] placeholder:text-[#929395] transition-colors ${
          errorText
            ? 'border-[#B54B4B]'
            : 'border-[rgba(241,237,230,0.24)] focus:border-[#C6A477]'
        } ${className}`}
        {...props}
      />
      {helperText && !errorText && (
        <p id={helperId} className="text-sm text-[#929395]">
          {helperText}
        </p>
      )}
      {errorText && (
        <p id={errorId} role="alert" className="text-sm font-medium text-[#ff9393]">
          {errorText}
        </p>
      )}
    </div>
  );
});

export interface TextAreaFieldProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement>,
    BaseFieldProps {}

export const TextAreaField = forwardRef<HTMLTextAreaElement, TextAreaFieldProps>(
  function TextAreaField({ label, helperText, errorText, id, className = '', ...props }, ref) {
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const errorId = `${fieldId}-error`;

    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId} className="text-[15px] font-medium text-[#F1EDE6]">
          {label}
        </label>
        <textarea
          ref={ref}
          id={fieldId}
          aria-invalid={Boolean(errorText) || undefined}
          aria-describedby={errorText ? errorId : undefined}
          className={`min-h-[112px] w-full rounded-[6px] border bg-[#17181B] px-3.5 py-2.5 text-base text-[#F1EDE6] placeholder:text-[#929395] transition-colors ${
            errorText
              ? 'border-[#B54B4B]'
              : 'border-[rgba(241,237,230,0.24)] focus:border-[#C6A477]'
          } ${className}`}
          {...props}
        />
        {helperText && !errorText && <p className="text-sm text-[#929395]">{helperText}</p>}
        {errorText && (
          <p id={errorId} role="alert" className="text-sm font-medium text-[#ff9393]">
            {errorText}
          </p>
        )}
      </div>
    );
  },
);

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectFieldProps
  extends SelectHTMLAttributes<HTMLSelectElement>,
    BaseFieldProps {
  options: readonly SelectOption[];
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, helperText, errorText, options, id, className = '', ...props },
  ref,
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-[15px] font-medium text-[#F1EDE6]">
        {label}
      </label>
      <select
        ref={ref}
        id={fieldId}
        aria-invalid={Boolean(errorText) || undefined}
        className={`min-h-[48px] w-full rounded-[6px] border bg-[#17181B] px-3.5 py-2.5 text-base text-[#F1EDE6] transition-colors ${
          errorText
            ? 'border-[#B54B4B]'
            : 'border-[rgba(241,237,230,0.24)] focus:border-[#C6A477]'
        } ${className}`}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-[#17181B] text-[#F1EDE6]">
            {option.label}
          </option>
        ))}
      </select>
      {helperText && !errorText && <p className="text-sm text-[#929395]">{helperText}</p>}
      {errorText && (
        <p role="alert" className="text-sm font-medium text-[#ff9393]">
          {errorText}
        </p>
      )}
    </div>
  );
});
