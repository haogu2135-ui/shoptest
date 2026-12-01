import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { resolveDefaultLabel, useSafeOptionalLanguage } from '../utils/optionalLanguage';
import { ShopIcon, SI } from './ShopIcon';
import { activateFocusTrap } from '../utils/focusTrap';
import './ShopDrawer.css';

export type ShopDrawerPlacement = 'bottom' | 'right' | 'left';

export type ShopDrawerProps = {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  extra?: React.ReactNode;
  placement?: ShopDrawerPlacement;
  height?: string | number;
  width?: string | number;
  rootClassName?: string;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
  ariaLabel?: string;
  titleAriaLabel?: string;
  closeLabel?: string;
};

const toCssSize = (value?: string | number) => {
  if (value == null) return undefined;
  return typeof value === 'number' ? `${value}px` : value;
};

const ShopDrawer: React.FC<ShopDrawerProps> = ({
  open,
  onClose,
  title,
  extra,
  placement = 'bottom',
  height,
  width,
  rootClassName = '',
  className = '',
  bodyClassName = '',
  children,
  ariaLabel,
  titleAriaLabel,
  closeLabel,
}) => {
  const lang = useSafeOptionalLanguage();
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
          const candidates = panel.querySelectorAll<HTMLElement>('[data-shop-drawer-initial-focus="true"]');
          for (let index = 0; index < candidates.length; index += 1) {
            const candidate = candidates[index];
            if (candidate !== closeRef.current) {
              return candidate;
            }
          }
        }
        return closeRef.current || null;
      },
      onEscape: () => onCloseRef.current(),
      excludeClassNames: ['shop-drawer__mask', 'ant-drawer-mask'],
      initialFocusDelayMs: 0,
    });
  }, [open]);

  if (!open) return null;

  const panelStyle: React.CSSProperties = {};
  if (placement === 'bottom' && height != null) panelStyle.height = toCssSize(height);
  if ((placement === 'right' || placement === 'left') && width != null) {
    panelStyle.width = toCssSize(width);
  }

  const drawer = (
    <div
      className={[
        'shop-drawer',
        `shop-drawer--${placement}`,
        'shop-drawer--open',
        'ant-drawer',
        `ant-drawer-${placement}`,
        'ant-drawer-open',
        rootClassName,
      ].filter(Boolean).join(' ')}
      role="presentation"
    >
      <button
        type="button"
        className="shop-drawer__mask ant-drawer-mask"
        aria-label={resolvedCloseLabel}
        title={resolvedCloseLabel}
        tabIndex={-1}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        className={[
          'shop-drawer__panel',
          'ant-drawer-content-wrapper',
          'ant-drawer-content',
          className,
        ].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-label={labelledBy ? undefined : resolvedAriaLabel}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        style={panelStyle}
      >
        <div className="shop-drawer__header ant-drawer-header">
          <div className="shop-drawer__title ant-drawer-title" id={hasTitle ? titleId : undefined}>{title}</div>
          {extra ? <div className="shop-drawer__extra">{extra}</div> : null}
          <button
            ref={closeRef}
            type="button"
            className="shop-drawer__close ant-drawer-close"
            aria-label={resolvedCloseLabel}
            title={resolvedCloseLabel}
            data-shop-drawer-initial-focus="true"
            onClick={onClose}
          >
            <ShopIcon path={SI.close} />
          </button>
        </div>
        <div className={['shop-drawer__body', 'ant-drawer-body', bodyClassName].filter(Boolean).join(' ')}>
          {children}
        </div>
      </div>
    </div>
  );

  // Fixed overlays must not inherit a page shell's clipping or stacking context.
  return typeof document === 'undefined' ? drawer : createPortal(drawer, document.body);
};

export default ShopDrawer;
