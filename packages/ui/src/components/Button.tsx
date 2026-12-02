import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'confirm' | 'cancel';
export type ButtonSize = 'md' | 'lg' | 'accessible';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-[#C6A477] text-[#101113] border border-[#C6A477] hover:bg-[#d3b68d] font-semibold',
  secondary:
    'bg-[#242528] text-[#F1EDE6] border border-[rgba(198,164,119,0.38)] hover:border-[#C6A477] hover:bg-[#2c2d31] font-medium',
  ghost:
    'bg-transparent text-[#F1EDE6] border border-transparent hover:border-[rgba(198,164,119,0.35)] hover:bg-[#17181B] font-medium',
  danger: 'bg-[#9B3535] text-[#F1EDE6] border border-[#B54B4B] hover:bg-[#ad4040] font-semibold',
  confirm: 'bg-[#2D5E44] text-[#F1EDE6] border border-[#4f936f] hover:bg-[#367052] font-bold',
  cancel: 'bg-[#242528] text-[#F1EDE6] border-2 border-[#B54B4B] hover:bg-[#332224] font-bold',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'min-h-[48px] min-w-[48px] px-5 py-2.5 text-[15px] rounded-[6px]',
  lg: 'min-h-[56px] min-w-[56px] px-6 py-3 text-base rounded-[8px]',
  accessible: 'min-h-[64px] min-w-[64px] px-7 py-4 text-lg rounded-[10px]',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    leftIcon,
    rightIcon,
    fullWidth = false,
    disabled,
    className = '',
    children,
    type = 'button',
    ...props
  },
  ref,
) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center gap-2.5 transition-colors duration-150 select-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon
      )}
      <span>{children}</span>
      {!loading ? rightIcon : null}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: 'secondary' | 'ghost' | 'primary';
  size?: 'md' | 'accessible';
  icon: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, variant = 'secondary', size = 'md', icon, className = '', type = 'button', ...props },
  ref,
) {
  const sizeClass =
    size === 'accessible'
      ? 'min-h-[64px] min-w-[64px] h-16 w-16'
      : 'min-h-[48px] min-w-[48px] h-12 w-12';

  const variantClass =
    variant === 'primary'
      ? 'bg-[#C6A477] text-[#101113] border border-[#C6A477] hover:bg-[#d3b68d]'
      : variant === 'ghost'
        ? 'bg-transparent text-[#F1EDE6] border border-transparent hover:border-[rgba(198,164,119,0.4)] hover:bg-[#242528]'
        : 'bg-[#242528] text-[#F1EDE6] border border-[rgba(198,164,119,0.35)] hover:border-[#C6A477]';

  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center rounded-[8px] transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${sizeClass} ${variantClass} ${className}`}
      {...props}
    >
      {icon}
    </button>
  );
});
