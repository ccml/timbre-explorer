import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MidiInputService } from '../core/midi/midi-input.service';

/** Connexion d'un clavier MIDI, et ce qui est branché. */
@Component({
  selector: 'app-midi-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (midi.status() === 'idle' || midi.status() === 'denied') {
      <button type="button" (click)="midi.connect()">
        {{ midi.status() === 'idle' ? 'Connecter un clavier MIDI' : 'Réessayer' }}
      </button>
    }
    <span role="status">{{ text() }}</span>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    span {
      overflow-wrap: anywhere;
    }
  `,
})
export class MidiStatusComponent {
  protected readonly midi = inject(MidiInputService);

  protected readonly text = computed(() => {
    switch (this.midi.status()) {
      case 'idle':
        return '';
      case 'pending':
        return 'Autorisez l’accès MIDI dans le message du navigateur.';
      case 'denied':
        return 'Accès MIDI refusé : autorisez-le dans les réglages du site.';
      case 'unsupported':
        return 'MIDI impossible avec ce navigateur : utilisez Chrome, Edge ou Firefox.';
      case 'ready': {
        const names = this.midi.inputs().map(({ name }) => name);
        if (names.length === 0) {
          return 'MIDI prêt : branchez un clavier, il sera reconnu tout seul.';
        }
        return this.midi.needsGesture()
          ? 'Cliquez une fois dans la page pour autoriser le son.'
          : `MIDI : ${names.join(', ')}`;
      }
    }
  });
}
