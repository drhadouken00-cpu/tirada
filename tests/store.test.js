import { describe, it, expect } from 'vitest';
import { createStore, memoryStorage } from '../src/store.js';

describe('persistencia local', () => {
  it('set «Mis Dados» = 3d10 rojos persiste tras recargar', () => {
    const ls = memoryStorage();
    const s1 = createStore(ls);
    const saved = s1.saveSet({ name: 'Mis Dados', gameId: 'dnd', groups: [{ type: 'd10', count: 3, color: 'rojo' }] });
    s1.setPrefs({ activeSetByGame: { dnd: saved.id } });
    // "recarga": nueva instancia sobre el mismo almacenamiento
    const s2 = createStore(ls);
    const set = s2.getSet(s2.getPrefs().activeSetByGame.dnd);
    expect(set.name).toBe('Mis Dados');
    expect(set.groups).toEqual([{ type: 'd10', count: 3, color: 'rojo' }]);
    expect(s2.listSets('dnd').map((x) => x.name)).toContain('Mis Dados');
  });
  it('historial limitado a 50 y búsqueda sin tildes', () => {
    const s = createStore(memoryStorage());
    for (let i = 0; i < 60; i++) s.addHistory({ gameName: i % 2 ? 'Vampiro 5ª edición' : 'Fate condensado', setName: 'x', composition: '1d10', dice: [], result: { headline: String(i), headlineLabel: 'Total' } });
    expect(s.getHistory()).toHaveLength(50);
    expect(s.searchHistory('fate').length).toBe(25);
    expect(s.searchHistory('edicion').length).toBe(25);
  });
  it('valores del panel «Sistema» persisten por juego y van al historial', () => {
    const ls = memoryStorage();
    const s1 = createStore(ls);
    s1.setPrefs({ systemByGame: { fate: { habilidad: 4, bonus: 2, dificultad: 3, _on: { dificultad: true } }, v5: { reserva: 7, hambre: 3, dificultad: 2, colorNormal: 'negro', _on: {} } } });
    const p = createStore(ls).getPrefs();
    expect(p.systemByGame.fate.habilidad).toBe(4);
    expect(p.systemByGame.v5.hambre).toBe(3);
    s1.addHistory({ gameName: 'Fate condensado', setName: 'x', composition: '4dF', dice: [], params: { habilidad: 4, bonus: 2, dificultad: 3 }, system: p.systemByGame.fate, result: { headline: '+5 Excelente', headlineLabel: 'Resultado' } });
    expect(createStore(ls).getHistory()[0].system.bonus).toBe(2);
  });
  it('preferencias recordadas (sonido, volumen, calidad)', () => {
    const ls = memoryStorage();
    createStore(ls).setPrefs({ soundOn: false, volume: 0.3, quality: 'reducida' });
    const p = createStore(ls).getPrefs();
    expect([p.soundOn, p.volume, p.quality]).toEqual([false, 0.3, 'reducida']);
  });
  it('calidad: por defecto alta y sin elección del usuario; la reducción automática no pisa la elección manual', () => {
    const ls = memoryStorage();
    const d = createStore(ls).getPrefs();
    expect([d.quality, d.qualityUser, d.qualityAuto]).toEqual(['alta', false, false]);
    createStore(ls).setPrefs({ quality: 'reducida', qualityAuto: true });
    expect(createStore(ls).getPrefs().qualityAuto).toBe(true);
    createStore(ls).setPrefs({ quality: 'alta', qualityUser: true, qualityAuto: false });
    const p = createStore(ls).getPrefs();
    expect([p.quality, p.qualityUser, p.qualityAuto]).toEqual(['alta', true, false]);
  });
});
