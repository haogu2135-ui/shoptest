import React from 'react';
import { ShopIcon, SI } from './ShopIcon';

type InlineCopyButtonProps = {
  copied: boolean;
  label: string;
  copiedLabel: string;
  className?: string;
  dataTestAttr?: string;
  onClick: () => void;
};

/**
 * Lightweight icon+label button for one-click copying of order, tracking, or promo codes.
 */
const InlineCopyButton: React.FC<InlineCopyButtonProps> = ({
  copied,
  label,
  copiedLabel,
  className = '',
  dataTestAttr,
  onClick,
}) => (
  <button
    type="button"
    className={className}
    aria-label={copied ? `${label} (${copiedLabel})` : label}
    title={label}
    data-copied={copied ? 'true' : 'false'}
    data-copy-control={dataTestAttr}
    onClick={onClick}
  >
    <span aria-hidden="true">
      <ShopIcon path={copied ? SI.check : SI.copy} />
    </span>
    <span>{copied ? copiedLabel : label}</span>
  </button>
);

export default InlineCopyButton;
