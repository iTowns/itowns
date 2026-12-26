import { Vector3 } from 'three';
import {
    CameraUtils,
    Coordinates,
    CopcSource, CopcLayer,
    EntwinePointTileSource, EntwinePointTileLayer,
    PotreeSource, PotreeLayer,
    Potree2Source, Potree2Layer,
    PNTS_MODE,
} from 'itowns';

export function getFormat(url, format) {
    if (format !== 'auto') { return format; }
    if (url.includes('.copc.laz')) { return 'copc'; }
    if (url.includes('ept.json')) { return 'ept'; }
    if (url.includes('cloud.js')) { return 'potree'; }
    if (url.includes('metadata.json')) { return 'potree2'; }
    throw new Error(`Cannot infer format from URL ${url}`);
}

export function getPointCloudClass(format) {
    if (format === 'copc') {
        return { Source: CopcSource, Layer: CopcLayer };
    }
    if (format === 'ept') {
        return { Source: EntwinePointTileSource, Layer: EntwinePointTileLayer };
    }
    if (format === 'potree') {
        return { Source: PotreeSource, Layer: PotreeLayer };
    }
    if (format === 'potree2') {
        return { Source: Potree2Source, Layer: Potree2Layer };
    }

    throw new Error(`Unsupported format ${format}`);
}

export function getDefaultAttribute(format) {
    if (format === 'copc' || format === 'ept') {
        return PNTS_MODE.INTENSITY;
    }
    if (format === 'potree' || format === 'potree2') {
        return PNTS_MODE.COLOR;
    }
    throw new Error(`Unsupported format ${format}`);
}

export function zoomToLayer(view, layer) {
    const camera = view.camera3D;
    const obb = layer.root.clampOBB;

    const center = obb.box3D.getCenter(new Vector3());
    obb.localToWorld(center);
    const length = obb.box3D.getSize(new Vector3()).length();

    const fov = camera.fov * (Math.PI / 180);
    const radius = length / 2;
    const distance = radius / Math.tan(fov / 2);

    camera.far = 2 * distance;
    camera.updateProjectionMatrix();

    // look at the center of the layer from above, with the north upward
    CameraUtils.transformCameraToLookAtTarget(view, camera, {
        coord: new Coordinates(view.referenceCrs).setFromVector3(center),
        range: distance,
        tilt: 90,
        heading: 0,
    });
}

export function zoomToLayerGlobe(view, layer) {
    const lookAt = layer.root.clampOBB.position;
    const coordLookAt = new Coordinates(view.referenceCrs).setFromVector3(lookAt);

    const size = new Vector3();
    layer.root.clampOBB.box3D.getSize(size);

    view.controls.lookAtCoordinate({
        coord: coordLookAt,
        range: 2 * size.length(),
    }, false);
}
