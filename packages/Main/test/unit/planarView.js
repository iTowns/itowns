import * as THREE from 'three';
import assert from 'assert';
import { Extent } from '@itowns/geographic';
import PlanarView from 'Core/Prefab/PlanarView';
import Renderer from './bootstrap';


describe('Planar View', function () {
    let renderer;
    let extent;

    before(function () {
        renderer = new Renderer();
        extent = new Extent('EPSG:4326', 0, 1, 0, 1);
    });

    it('keeps Z-up local to the camera without changing other Three.js scenes', function () {
        assert.deepStrictEqual(new THREE.Object3D().up.toArray(), [0, 1, 0]);
        const view = new PlanarView(renderer.domElement, extent, { renderer, noControls: true });
        assert.deepStrictEqual(view.camera3D.up.toArray(), [0, 0, 1]);
        assert.deepStrictEqual(new THREE.Object3D().up.toArray(), [0, 1, 0]);
    });

    it('should not instantiate controls if requested', function () {
        const planarView = new PlanarView(renderer.domElement, extent, { renderer, noControls: true });
        assert.ok(planarView.controls === undefined);
    });
});
