import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import InlineCopyButton from './InlineCopyButton';

describe('InlineCopyButton', () => {
  it('renders uncopied state with accessible label, attribute, and click handler', () => {
    const onClick = jest.fn();
    render(
      <InlineCopyButton
        copied={false}
        label="Copy code"
        copiedLabel="Copied"
        className="custom-copy-btn"
        dataTestAttr="coupon-code"
        onClick={onClick}
      />,
    );

    const button = screen.getByRole('button', { name: 'Copy code' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass('custom-copy-btn');
    expect(button).toHaveAttribute('title', 'Copy code');
    expect(button).toHaveAttribute('data-copied', 'false');
    expect(button).toHaveAttribute('data-copy-control', 'coupon-code');
    expect(screen.getByText('Copy code')).toBeInTheDocument();

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('renders copied state with updated label, aria-label, and data-copied attribute', () => {
    render(
      <InlineCopyButton
        copied
        label="Copy order number"
        copiedLabel="Copied!"
        dataTestAttr="order-no"
        onClick={jest.fn()}
      />,
    );

    const button = screen.getByRole('button', { name: 'Copy order number (Copied!)' });
    expect(button).toHaveAttribute('data-copied', 'true');
    expect(button).toHaveAttribute('data-copy-control', 'order-no');
    expect(screen.getByText('Copied!')).toBeInTheDocument();
  });
});
