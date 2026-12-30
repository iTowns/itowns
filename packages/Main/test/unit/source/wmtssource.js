import assert from 'assert';
import WMTSSource from 'Source/WMTSSource';

import Tile from 'Core/Tile/Tile';

describe('WMTSSource', function () {
    const paramsWMTS = {
        url: 'http://domain.com',
        name: 'name',
        crs: 'EPSG:4326',
        tileMatrixSet: 'PM',
    };
    const vendorSpecific = {
        buffer: 4096,
        format_options: 'dpi:300;quantizer:octree',
        tiled: true,
    };

    it('should throw an error for having no name', function () {
        assert.throws(() => new WMTSSource({}), Error);
    });

    it('should instance and use WMTSSource', function () {
        const source = new WMTSSource(paramsWMTS);
        const extent = new Tile('TMS:3857', 5, 0, 0);
        assert.ok(source.isWMTSSource);
        assert.ok(source.urlFromExtent(extent));
        assert.ok(source.hasData(extent));
    });

    it('should order GetTile parameters as recommended by WMTS 1.0.0', function () {
        const source = new WMTSSource({
            ...paramsWMTS,
            url: 'https://example.com/wmts?key=abc',
            crs: 'EPSG:3857',
            format: 'image/jpeg',
        });
        const tile = new Tile('TMS:3857', 6, 22, 32);
        assert.strictEqual(source.urlFromExtent(tile),
            'https://example.com/wmts?key=abc&SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
            '&LAYER=name&STYLE=normal&FORMAT=image/jpeg' +
            '&TILEMATRIXSET=PM&TILEMATRIX=6&TILEROW=22&TILECOL=32');
    });

    it('should instance with tileMatrixSet', function () {
        paramsWMTS.tileMatrixSet = 'PM';
        paramsWMTS.tileMatrixSetLimits = {
            0: { minTileRow: 0, maxTileRow: 1, minTileCol: 0, maxTileCol: 1 },
            1: { minTileRow: 0, maxTileRow: 2, minTileCol: 0, maxTileCol: 2 },
            2: { minTileRow: 0, maxTileRow: 4, minTileCol: 0, maxTileCol: 4 },
            3: { minTileRow: 0, maxTileRow: 8, minTileCol: 0, maxTileCol: 8 },
            4: { minTileRow: 0, maxTileRow: 16, minTileCol: 0, maxTileCol: 16 },
            5: { minTileRow: 0, maxTileRow: 32, minTileCol: 0, maxTileCol: 32 },
        };
        const source = new WMTSSource(paramsWMTS);
        const extent = new Tile('TMS:3857', 5, 0, 0);
        source.onLayerAdded({ out: { crs: 'EPSG:4326' } });
        assert.ok(source.isWMTSSource);
        assert.ok(source.urlFromExtent(extent));
        assert.ok(source.hasData(extent));
    });

    it('should use vendor specific parameters for the creation of the WMTS url', function () {
        paramsWMTS.vendorSpecific = vendorSpecific;
        const source = new WMTSSource(paramsWMTS);
        const tile = new Tile('TMS:4326', 0, 10, 0);
        const url = source.urlFromExtent(tile);
        const end = '&buffer=4096&format_options=dpi:300;quantizer:octree&tiled=true';
        assert.ok(url.endsWith(end));
    });
});

