import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { resolveDefaultLabel, useSafeOptionalLanguage } from '../utils/optionalLanguage';
import ShopButton from './ShopButton';
import { ShopIcon, SI } from './ShopIcon';
import { activateFocusTrap } from '../utils/focusTrap';
import './ShopModal.css';

export type ShopModalButtonProps = {
  disabled?: boolean;
  loading?: boolean;
  danger?: boolean;
  'aria-label'?: string;
  title?: string;
};

export type ShopModalProps = {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  footer?: React.ReactNode | null;
  onOk?: () => void | Promise<void>;
  okText?: React.ReactNode;
  cancelText?: React.ReactNode;
  okButtonProps?: ShopModalButtonProps;
  cancelButtonProps?: ShopModalButtonProps;
  width?: string | number;
  rootClassName?: string;
  className?: string;
  children?: React.ReactNode;
  ariaLabel?: string;
  titleAriaLabel?: string;
  closeLabel?: string;
  maskClosable?: boolean;
  closable?: boolean;
  confirmLoading?: boolean;
};

const toCssSize = (value?: string | number) => {
  if (value == null) return undefined;
  return typeof value === 'number' ? `${value}px` : value;
};

const ShopModal: React.FC<ShopModalProps> = ({
  open,
  onClose,
  title,
  footer,
  onOk,
  okText,
  cancelText,
  okButtonProps,
  cancelButtonProps,
  width,
  rootClassName = '',
  className = '',
  children,
  ariaLabel,
  titleAriaLabel,
  closeLabel,
  maskClosable = true,
  closable = true,
  confirmLoading = false,
}) => {
  const lang = useSafeOptionalLanguage();
  const resolvedOkText = okText ?? resolveDefaultLabel(lang, 'common.confirm', 'OK');
  const resolvedCancelText = cancelText ?? resolveDefaultLabel(lang, 'common.cancel', 'Cancel');
  const resolvedCloseLabel = closeLabel ?? resolveDefaultLabel(lang, 'common.close', 'Close');
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();
  const hasTitle = Boolean(title);
  const labelledBy = !ariaLabel && !titleAriaLabel && hasTitle ? titleId : undefined;
  const resolvedAriaLabel = ariaLabel
    || titleAriaLabel
    || (!hasTitle ? resolvedCloseLabel : (typeof title === 'string' ? title : resolvedCloseLabel));

  useEffect(() => {
    if (!open) return;
    return activateFocusTrap({
      getPanel: () => panelRef.current,
      getInitialFocus: () => {
        const panel = panelRef.current;
        if (panel) {
          const candidates = panel.querySelectorAll<HTMLElement>('[data-shop-modal-initial-focus="true"]');
          for (let index = 0; index < candidates.length; index += 1) {
            const candidate = candidates[index];
            if (candidate !== closeRef.current) {
              return candidate;
            }
          }
        }
        return closeRef.current || null;
      },
      onEscape: (closable || maskClosable) ? () => onCloseRef.current() : undefined,
      escapeEnabled: closable || maskClosable,
      excludeClassNames: ['shop-modal__mask'],
      initialFocusDelayMs: 0,
    });
  }, [open, closable, maskClosable]);

  if (!open) return null;

  const defaultFooter = (
    <>
      <ShopButton
        onClick={onClose}
        disabled={cancelButtonProps?.disabled}
        aria-label={cancelButtonProps?.['aria-label'] || (typeof resolvedCancelText === 'string' ? resolvedCancelText : resolvedCloseLabel)}
        title={cancelButtonProps?.title || (typeof resolvedCancelText === 'string' ? resolvedCancelText : resolvedCloseLabel)}
      >
        {resolvedCancelText}
      </ShopButton>
      <ShopButton
        type="primary"
        danger={okButtonProps?.danger}
        onClick={() => {
          void onOk?.();
        }}
        disabled={okButtonProps?.disabled}
        loading={okButtonProps?.loading || confirmLoading}
        aria-label={okButtonProps?.['aria-label'] || (typeof resolvedOkText === 'string' ? resolvedOkText : undefined)}
        title={okButtonProps?.title || (typeof resolvedOkText === 'string' ? resolvedOkText : undefined)}
      >
        {resolvedOkText}
      </ShopButton>
    </>
  );

  const resolvedFooter = footer === null ? null : footer ?? (onOk ? defaultFooter : null);
  const panelStyle: React.CSSProperties = {};
  if (width != null) panelStyle.width = toCssSize(width);

  const modal = (
    <div className={`shop-modal shop-modal--open ${rootClassName}`.trim()} role="presentation">
      {maskClosable ? (
        <button
          type="button"
          className="shop-modal__mask"
          aria-label={resolvedCloseLabel}
          title={resolvedCloseLabel}
          tabIndex={-1}
          onClick={onClose}
        />
      ) : (
        <div className="shop-modal__mask" aria-hidden="true" />
      )}
      <div className="shop-modal__wrap">
        <div
          ref={panelRef}
          className={`shop-modal__panel ${className}`.trim()}
          role="dialog"
          aria-modal="true"
          aria-label={labelledBy ? undefined : resolvedAriaLabel}
          aria-labelledby={labelledBy}
          tabIndex={-1}
          style={panelStyle}
        >
          <div className="shop-modal__content">
            {closable ? (
              <button
                ref={closeRef}
                type="button"
                className="shop-modal__close"
                aria-label={resolvedCloseLabel}
                title={resolvedCloseLabel}
                data-shop-modal-initial-focus="true"
                onClick={onClose}
              >
                <ShopIcon path={SI.close} />
              </button>
            ) : null}
            {title ? (
              <div className="shop-modal__header">
                <div className="shop-modal__title" id={titleId}>{title}</div>
              </div>
            ) : null}
            <div className="shop-modal__body">{children}</div>
            {resolvedFooter != null ? <div className="shop-modal__footer">{resolvedFooter}</div> : null}
          </div>
        </div>
      </div>
    </div>
  );

  // Fixed overlays must not inherit a page shell's clipping or stacking context.
  return typeof document === 'undefined' ? modal : createPortal(modal, document.body);
};

export default ShopModal;
