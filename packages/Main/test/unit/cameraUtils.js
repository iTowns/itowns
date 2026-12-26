import * as THREE from 'three';
import assert from 'assert';
import { Coordinates, Ellipsoid, Extent, CRS } from '@itowns/geographic';
import CameraUtils from 'Utils/CameraUtils';
import DEMUtils from 'Utils/DEMUtils';
import Camera, { CAMERA_TYPE } from 'Renderer/Camera';

CRS.defs('EPSG:2154', '+proj=lcc +lat_1=49 +lat_2=44 +lat_0=46.5 +lon_0=3 +x_0=700000 +y_0=6600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');

function equalToFixed(value1, value2, toFixed) {
    return value1.toFixed(toFixed) === value2.toFixed(toFixed);
}

describe('Camera utils unit test', function () {
    THREE.Object3D.DEFAULT_UP = new THREE.Vector3(0, 0, 1);

    const original = DEMUtils.getElevationValueAt;

    before(() => {
        DEMUtils.getElevationValueAt = () => 0;
    });

    after(() => {
        DEMUtils.getElevationValueAt = original;
    });

    const raycaster = new THREE.Raycaster();
    const center = new THREE.Vector2();
    const ellipsoid = new Ellipsoid();

    function pickEllipsoid(camera) {
        raycaster.setFromCamera(center, camera);
        return ellipsoid.intersection(raycaster.ray);
    }

    const view = {};
    const camera = new THREE.PerspectiveCamera();

    view.getPickingPositionFromDepth = function getPickingPositionFromDepth() {
        return pickEllipsoid(camera);
    };
    view.referenceCrs = 'EPSG:4978';
    view.getLayers = () => [{
        extent: {
            crs: 'EPSG:4326',
        },
    }];
    view.addFrameRequester = () => {};
    view.removeFrameRequester = () => {};
    view.notifyChange = () => { camera.updateMatrixWorld(true); };
    view.dispatchEvent = () => {};

    const range = 25000000;
    const coord = new Coordinates('EPSG:4326', 2.35, 48.85, 0);

    it('init like expected', function (done) {
        const params = { range, coord };
        CameraUtils.transformCameraToLookAtTarget(view, camera, params)
            .then((result) => {
                assert.ok(equalToFixed(result.range, params.range, 1));
                assert.ok(equalToFixed(result.coord.longitude, params.coord.longitude, 4));
                assert.ok(equalToFixed(result.coord.latitude, params.coord.latitude, 4));
                done();
            }).catch(done);
    });
    it('should set range like expected', function (done) {
        const params = { range: 10000 };
        CameraUtils.transformCameraToLookAtTarget(view, camera, params)
            .then((result) => {
                const range = result.range;
                assert.ok(equalToFixed(range, params.range, 1));
                done();
            }).catch(done);
    });
    it('should look at coordinate like expected', function (done) {
        const params = { coord: coord.clone() };
        params.coord.setFromValues(params.coord.longitude + 1, params.coord.latitude + 1, 0);
        CameraUtils.transformCameraToLookAtTarget(view, camera, params)
            .then((result) => {
                assert.ok(equalToFixed(result.coord.longitude, params.coord.longitude, 4));
                assert.ok(equalToFixed(result.coord.latitude, params.coord.latitude, 4));
                done();
            }).catch(done);
    });
    it('should tilt like expected', function (done) {
        const params = { tilt: 38 };
        CameraUtils.transformCameraToLookAtTarget(view, camera, params)
            .then((result) => {
                assert.ok(equalToFixed(result.tilt, params.tilt, 4));
                done();
            }).catch(done);
    });
    it('should heading like expected', function (done) {
        const params = { heading: 147 };
        CameraUtils.transformCameraToLookAtTarget(view, camera, params)
            .then((result) => {
                assert.ok(equalToFixed(result.heading, params.heading, 4));
                done();
            }).catch(done);
    });
    it('should heading, tilt, range and coordinate like expected', function (done) {
        const params = { heading: 17, tilt: 80, range: 20000, coord: coord.clone() };
        params.coord.setFromValues(params.coord.longitude + 5, params.coord.latitude + 5, 0);
        CameraUtils.transformCameraToLookAtTarget(view, camera, params)
            .then((result) => {
                assert.ok(equalToFixed(result.heading, params.heading, 4));
                assert.ok(equalToFixed(result.tilt, params.tilt, 4));
                assert.ok(equalToFixed(result.range, params.range, 1));
                assert.ok(equalToFixed(result.coord.longitude, params.coord.longitude, 4));
                assert.ok(equalToFixed(result.coord.latitude, params.coord.latitude, 4));
                done();
            }).catch(done);
    });

    // TODO: to verify and recode
    /* the Promise animateCameraToLookAtTarget is never resolving...
    it('should heading, tilt, range and coordinate like expected with animation (200ms)', function (done) {
        const params = { heading: 17, tilt: 80, range: 20000, coord: coord.clone(), time: 200 };
        params.coord.setFromValues(params.coord.longitude + 3, params.coord.latitude + 4, 0);
        CameraUtils.animateCameraToLookAtTarget(view, camera, params)
            .then((result) => {
                // we never pass here
                assert.ok(equalToFixed(result.heading, params.heading, 4));
                assert.ok(equalToFixed(result.tilt, params.tilt, 4));
                assert.ok(equalToFixed(result.range, params.range, 1));
                assert.ok(equalToFixed(result.coord.longitude, params.coord.longitude, 4));
                assert.ok(equalToFixed(result.coord.latitude, params.coord.latitude, 4));
                done();
            }).catch(done);// neither here
    });
    */

    it('should transform camera from given extent', function () {
        view.isPlanarView = true;
        view.isGlobeView = false;
        view.referenceCrs = 'EPSG:2154';
        const orthographicCamera = new Camera(view.referenceCrs, 60, 40, { type: CAMERA_TYPE.ORTHOGRAPHIC });
        let camera3D = orthographicCamera.camera3D;

        // let r the ratio width / height of the camera
        // let R the ratio width / height if the extent

        // case r > R (r = 1.5 and R = 0.75)
        const subExtent = new Extent(view.referenceCrs, 0, 3, 0, 4);
        CameraUtils.transformCameraToLookAtTarget(view, camera3D, subExtent);
        assert.equal(
            (camera3D.top - camera3D.bottom) / camera3D.zoom,
            subExtent.planarDimensions().y,
        );
        assert.equal(
            (camera3D.right - camera3D.left) / camera3D.zoom,
            subExtent.planarDimensions().y * 1.5,
        );

        // case r < R (r = 1.5 and R = 2.0)
        subExtent.set(0, 10, 0, 5);
        CameraUtils.transformCameraToLookAtTarget(view, camera3D, subExtent);
        assert.ok(
            (camera3D.top - camera3D.bottom) / camera3D.zoom - subExtent.planarDimensions().x / 1.5 < 10 ** -14,
        );
        assert.equal(
            (camera3D.right - camera3D.left) / camera3D.zoom,
            subExtent.planarDimensions().x,
        );

        const perspectiveCamera = new Camera(view.referenceCrs, 60, 40);
        camera3D = perspectiveCamera.camera3D;

        subExtent.set(0, 3, 0, 4);
        CameraUtils.transformCameraToLookAtTarget(view, camera3D, subExtent);
        camera3D.updateMatrixWorld(true);
        assert.ok(
            CameraUtils.getCameraTransformOptionsFromExtent(view, camera3D, subExtent).range -
            subExtent.planarDimensions().y / (2 * Math.tan(THREE.MathUtils.degToRad(camera3D.fov) / 2)) < 10 ** -14,
        );
    });

    describe('without tiled geometry layer', function () {
        const planarCoord = new Coordinates('EPSG:2154', 650000, 6860000, -25);

        function createView(referenceCrs) {
            const requesters = new Set();
            return {
                referenceCrs,
                requesters,
                getLayers: () => [],
                getPickingPositionFromDepth: () => {},
                addFrameRequester: (event, requester) => requesters.add(requester),
                removeFrameRequester: (event, requester) => requesters.delete(requester),
                notifyChange: () => {},
                dispatchEvent: () => {},
            };
        }

        it('should look at the target from above in a planar view', async function () {
            const planarView = createView('EPSG:2154');
            const { camera3D } = new Camera(planarView.referenceCrs, 60, 40);

            const result = await CameraUtils.transformCameraToLookAtTarget(planarView, camera3D, {
                coord: planarCoord, range: 500, tilt: 90, heading: 0,
            });

            // the altitude of the coordinate is kept, even below zero
            assert.equal(result.coord.altitude, -25);
            assert.ok(camera3D.position.distanceTo(new THREE.Vector3(650000, 6860000, 475)) < 1e-6);
            // looking down, with the north upward
            const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera3D.quaternion);
            const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera3D.quaternion);
            assert.ok(forward.distanceTo(new THREE.Vector3(0, 0, -1)) < 1e-6);
            assert.ok(up.distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-6);
        });

        it('should look at the target in a globe view', async function () {
            const globeView = createView('EPSG:4978');
            const { camera3D } = new Camera(globeView.referenceCrs, 60, 40);
            const target = new Coordinates('EPSG:4326', 2.35, 48.85, 120);

            const result = await CameraUtils.transformCameraToLookAtTarget(globeView, camera3D, {
                coord: target.as('EPSG:4978'), range: 500, tilt: 45, heading: 0,
            });

            assert.ok(Math.abs(result.coord.longitude - target.longitude) < 1e-6);
            assert.ok(Math.abs(result.coord.latitude - target.latitude) < 1e-6);
            assert.ok(Math.abs(result.coord.altitude - target.altitude) < 1e-3);
            const position = target.as('EPSG:4978').toVector3();
            assert.ok(Math.abs(camera3D.position.distanceTo(position) - 500) < 1e-3);
        });

        it('should animate the camera to the altitude of the target', async function () {
            const planarView = createView('EPSG:2154');
            const { camera3D } = new Camera(planarView.referenceCrs, 60, 40);
            camera3D.position.set(649000, 6859000, 2000);

            const animation = CameraUtils.animateCameraToLookAtTarget(planarView, camera3D, {
                coord: planarCoord, range: 500, tilt: 90, heading: 0, time: 20,
            });
            const loop = setInterval(() => planarView.requesters.forEach(requester => requester()), 5);
            const result = await animation;
            planarView.requesters.forEach(requester => requester());
            clearInterval(loop);

            assert.ok(result.finished);
            assert.ok(camera3D.position.distanceTo(new THREE.Vector3(650000, 6860000, 475)) < 1e-6);
        });
    });
});
