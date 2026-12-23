/**
 * A part of a screen whose code loads by itself (PF-41): when it does not come, or breaks, it is
 * left out and `onMissing` is told. The rest of the screen stays; without this React would take
 * all of it down.
 */
import { Component, type ReactNode } from 'react';

interface PartProps {
  readonly onMissing: () => void;
  readonly children: ReactNode;
}

export class Part extends Component<PartProps, { readonly missing: boolean }> {
  override state = { missing: false };

  static getDerivedStateFromError(): { missing: boolean } {
    return { missing: true };
  }

  override componentDidCatch(): void {
    this.props.onMissing();
  }

  override render(): ReactNode {
    return this.state.missing ? null : this.props.children;
  }
}
