import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { LeafletBlock } from '@core-domain';

import {
  type LeafletPersistedViewState,
  LeafletRuntimeService,
} from '../../../application/services/leaflet-runtime.service';
import { LeafletMapComponent } from './leaflet-map.component';

// The real service pulls the catalog, which this component test does not need.
jest.mock('../../../application/services/leaflet-runtime.service', () => ({
  LeafletRuntimeService: class LeafletRuntimeService {},
}));

const MAP_ID = 'image-map';

function createFakeRuntimeService() {
  const states = new Map<string, LeafletPersistedViewState>();
  return {
    buildOverlayAssetUrl: (path: string) => `/assets/${path}`,
    persistViewState: (mapId: string, state: LeafletPersistedViewState) => states.set(mapId, state),
    getPersistedViewState: (mapId: string) => states.get(mapId) ?? null,
  };
}

class FakeImage {
  static last: FakeImage;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 1000;
  naturalHeight = 800;
  src = '';

  constructor() {
    FakeImage.last = this;
  }
}

function createFakeMap() {
  const handlers = new Map<string, Array<() => void>>();
  let center: [number, number] = [0, 0];
  let zoom = 6;
  const fire = (event: string) => handlers.get(event)?.forEach((handler) => handler());

  return {
    fire,
    on: (event: string, handler: () => void) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
    off: jest.fn(),
    getCenter: () => ({ lat: center[0], lng: center[1] }),
    getZoom: () => zoom,
    setView: jest.fn((nextCenter: [number, number], nextZoom: number) => {
      center = nextCenter;
      zoom = nextZoom;
      fire('moveend');
    }),
    fitBounds: jest.fn(() => {
      zoom = -1;
      fire('moveend');
    }),
    invalidateSize: jest.fn(),
    removeLayer: jest.fn(),
  };
}

describe('LeafletMapComponent initial view', () => {
  const block = {
    id: MAP_ID,
    imageOverlays: [{ path: 'debug-map.svg', topLeft: [0, 0], bottomRight: [0, 0] }],
  } as unknown as LeafletBlock;
  const leaflet = { imageOverlay: () => ({ addTo: jest.fn() }) };
  const originalImage = window.Image;

  let runtimeService: ReturnType<typeof createFakeRuntimeService>;
  let map: ReturnType<typeof createFakeMap>;
  let component: any;

  const render = (opts?: { resetView?: boolean; preferPersistedView?: boolean }) =>
    component.reconcileMapContent(leaflet, 'test', opts);
  const loadImage = () => {
    FakeImage.last.onload?.();
    jest.advanceTimersByTime(200);
  };
  const persistedZoom = () => runtimeService.getPersistedViewState(MAP_ID)?.zoom;

  beforeEach(() => {
    jest.useFakeTimers();
    window.Image = FakeImage as unknown as typeof Image;
    runtimeService = createFakeRuntimeService();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: LeafletRuntimeService, useValue: runtimeService },
      ],
    });
    component = TestBed.runInInjectionContext(() => new LeafletMapComponent());
    map = createFakeMap();
    component.block = block;
    component.mapContainer = { nativeElement: document.createElement('div') };
    component.map = map;
    component.setupMapViewPersistence();
  });

  afterEach(() => {
    window.Image = originalImage;
    jest.useRealTimers();
  });

  it('frames the image when the map moves before it has loaded', () => {
    render({ resetView: true, preferPersistedView: true });
    map.fire('moveend');

    expect(persistedZoom()).toBeUndefined();
    loadImage();

    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(persistedZoom()).toBe(-1);
  });

  it('keeps the remembered view when the map moves before the image has loaded', () => {
    runtimeService.persistViewState(MAP_ID, { center: [10, 20], zoom: 2, simpleCrs: true });

    render({ resetView: true, preferPersistedView: true });
    map.fire('moveend');
    loadImage();

    expect(map.setView).toHaveBeenCalledWith([10, 20], 2, { animate: false });
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('still frames the image when the block is updated before it has loaded', () => {
    render({ resetView: true, preferPersistedView: true });
    render({ resetView: false });
    loadImage();

    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('restores the remembered view when the block is updated before the image has loaded', () => {
    runtimeService.persistViewState(MAP_ID, { center: [10, 20], zoom: 2, simpleCrs: true });

    render({ resetView: true, preferPersistedView: true });
    render({ resetView: false });
    loadImage();

    expect(map.setView).toHaveBeenCalledWith([10, 20], 2, { animate: false });
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('drops the pending framing of a replaced image', () => {
    render({ resetView: true });
    FakeImage.last.onload?.();
    render({ resetView: true });
    jest.advanceTimersByTime(200);
    expect(map.fitBounds).not.toHaveBeenCalled();
    render({ resetView: false });
    loadImage();

    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(persistedZoom()).toBe(-1);
  });
});
