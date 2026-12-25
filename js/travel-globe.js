// Globe view of the world map on the travel page, for small screens, where
// the flat map is too small to read. It draws the countries of
// the flat map again on a sphere, in the same SVG paths, so hover, focus and
// the country popup of js/travel-map.js work on both views.
(function () {
    "use strict";

    var RADIANS = Math.PI / 180;
    var SIZE = 480;             // side of the globe view box
    var SPEED = 6;              // degrees a second, one turn a minute
    var FRAME_MS = 30;          // every second frame of a 60 Hz screen. More draws only cost battery
    var START = [79, 20];       // India
    var MAX_TILT = 50;          // past this, a polar country can wrap the far point of the globe
    var DRAG_START = 4;         // pixels, so a click with a small slip still opens a country
    var SMALL = "(max-width: 600px)"; // $on-palm in _sass
    var ERROR = "Cannot load the globe. This is the flat map.";

    // ---- Drawing. Plain sphere math: a map library took 15 ms and more for one frame.

    // Each ring becomes unit vectors (x, y, z), so a frame needs no trigonometry per point.
    // The file has whole numbers, `scale` to a degree: the first point of a ring, then the step to each next point.
    function prepare(countries, scale) {
        return countries.map(function (country) {
            var rings = [];
            country.polygons.forEach(function (polygon) {
                polygon.forEach(function (ring) {
                    var count = ring.length / 2;
                    var points = new Float64Array(count * 3);
                    var x = 0, y = 0;
                    for (var i = 0; i < count; i += 1) {
                        x += ring[i * 2];
                        y += ring[i * 2 + 1];
                        var lon = x / scale * RADIANS;
                        var lat = y / scale * RADIANS;
                        points[i * 3] = Math.cos(lat) * Math.cos(lon);
                        points[i * 3 + 1] = Math.cos(lat) * Math.sin(lon);
                        points[i * 3 + 2] = Math.sin(lat);
                    }
                    rings.push(points);
                });
            });
            return rings;
        });
    }

    // One SVG path per country for a globe that looks at (lon, lat). "" when the country is on the far side.
    function paths(shapes, lon, lat, size) {
        var sinLon = Math.sin(lon * RADIANS), cosLon = Math.cos(lon * RADIANS);
        var sinLat = Math.sin(lat * RADIANS), cosLat = Math.cos(lat * RADIANS);
        var radius = size / 2;
        // Screen position of a point (x right, y up, both -1 to 1), to one decimal.
        function at(x, y) {
            return Math.round((radius + radius * x) * 10) / 10 + "," + Math.round((radius - radius * y) * 10) / 10;
        }
        var out = new Array(shapes.length);
        for (var s = 0; s < shapes.length; s += 1) {
            var d = "";
            var rings = shapes[s];
            for (var r = 0; r < rings.length; r += 1) {
                var points = rings[r];
                var count = points.length / 3;
                // Start at a point on the near side, so the walk begins and ends in view.
                var start = -1;
                for (var i = 0; i < count && start < 0; i += 1) {
                    var across = cosLon * points[i * 3] + sinLon * points[i * 3 + 1];
                    if (sinLat * points[i * 3 + 2] + cosLat * across >= 0) start = i;
                }
                if (start < 0) continue;

                var wasNear = true, lastX = 0, lastY = 0, lastDepth = 0, outX = 0, outY = 0;
                for (var step = 0; step <= count; step += 1) {
                    var p = ((start + step) % count) * 3;
                    var px = points[p], py = points[p + 1], pz = points[p + 2];
                    var forward = cosLon * px + sinLon * py;
                    var x = cosLon * py - sinLon * px;
                    var y = cosLat * pz - sinLat * forward;
                    var depth = sinLat * pz + cosLat * forward;
                    var near = depth >= 0;
                    if (step === 0) {
                        d += "M" + at(x, y);
                    } else if (near !== wasNear) {
                        // The border crosses the horizon here. The cut point is on the rim.
                        var t = lastDepth / (lastDepth - depth);
                        var cutX = lastX + t * (x - lastX);
                        var cutY = lastY + t * (y - lastY);
                        var reach = Math.sqrt(cutX * cutX + cutY * cutY) || 1;
                        cutX /= reach;
                        cutY /= reach;
                        if (near) {
                            // Back in view: the hidden part becomes the short way along the rim.
                            d += "A" + radius + "," + radius + " 0 0," + (outX * cutY - outY * cutX > 0 ? 0 : 1) + " " + at(cutX, cutY);
                            if (step < count) d += "L" + at(x, y);
                        } else {
                            d += "L" + at(cutX, cutY);
                            outX = cutX;
                            outY = cutY;
                        }
                    } else if (near && step < count) {
                        d += "L" + at(x, y);
                    }
                    wasNear = near;
                    lastX = x;
                    lastY = y;
                    lastDepth = depth;
                }
                d += "Z";
            }
            out[s] = d;
        }
        return out;
    }

    // Tests time and check the two functions through this.
    window.travelGlobe = { prepare: prepare, paths: paths };

    // ---- The view on the page.

    var map = document.querySelector(".travel-map");
    if (!map) return;

    var svg = map.querySelector(".world-shape");
    var dialog = map.querySelector(".country-dialog");
    var spin = map.querySelector(".globe-spin");
    var note = map.querySelector(".map-note");
    var small = window.matchMedia(SMALL);
    var flatBox = svg.getAttribute("viewBox");
    var still = window.matchMedia("(prefers-reduced-motion: reduce)");

    var world = null;       // promise of { shapes, elements, flat, centers }
    var data = null;        // the same, once loaded
    var drawn = [];         // last path of each country, to skip the ones that did not change
    var on = false;
    var paused = still.matches;
    var onScreen = true;
    var view = START.slice();
    var frame = 0;
    var lastTime = 0;
    var drag = null;        // { id, x, y, moved, perPixel }
    var dragFrame = 0;

    var sea = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    sea.setAttribute("class", "globe-sea");
    sea.setAttribute("cx", SIZE / 2);
    sea.setAttribute("cy", SIZE / 2);
    sea.setAttribute("r", SIZE / 2);
    sea.setAttribute("aria-hidden", "true");
    svg.insertBefore(sea, svg.firstChild);

    function load() {
        if (!world) {
            world = fetch(map.dataset.maps + "world.json").then(function (response) {
                if (!response.ok) throw new Error("HTTP " + response.status);
                return response.json();
            }).then(function (json) {
                var elements = json.countries.map(function (country) {
                    return document.getElementById("country-" + country.id);
                });
                var centers = {};
                json.countries.forEach(function (country) { centers[country.id] = country.center; });
                return {
                    shapes: prepare(json.countries, json.scale),
                    elements: elements,
                    flat: elements.map(function (element) { return element && element.getAttribute("d"); }),
                    centers: centers
                };
            });
            // A failed load must not stick: the next change to a small screen tries again.
            world.catch(function () { world = null; });
        }
        return world;
    }

    function render() {
        var next = paths(data.shapes, view[0], view[1], SIZE);
        for (var i = 0; i < next.length; i += 1) {
            if (next[i] === drawn[i] || !data.elements[i]) continue;
            data.elements[i].setAttribute("d", next[i]);
            drawn[i] = next[i];
        }
    }

    function lookAt(lon, lat) {
        view = [lon, Math.max(-MAX_TILT, Math.min(MAX_TILT, lat))];
        render();
    }

    // The globe waits while the reader works with a country.
    function held() {
        return drag || dialog.open || map.classList.contains("is-raised");
    }

    function tick(now) {
        if (now - lastTime >= FRAME_MS) {
            if (!held()) lookAt(view[0] - SPEED * Math.min(now - lastTime, 100) / 1000, view[1]);
            lastTime = now;
        }
        frame = requestAnimationFrame(tick);
    }

    // One place decides if the loop runs, so no state change can leave two loops or none.
    function sync() {
        var run = on && !paused && onScreen;
        if (run && !frame) {
            lastTime = performance.now();
            frame = requestAnimationFrame(tick);
        } else if (!run && frame) {
            cancelAnimationFrame(frame);
            frame = 0;
        }
        spin.hidden = !on;
        spin.textContent = paused ? "Play" : "Pause";
    }

    function showFlat() {
        on = false;
        map.classList.remove("is-globe", "globe-loading");
        svg.setAttribute("viewBox", flatBox);
        if (data) {
            data.elements.forEach(function (element, i) {
                if (element) element.setAttribute("d", data.flat[i]);
            });
        }
        drawn = [];
        sync();
    }

    function showGlobe() {
        note.textContent = "";
        map.classList.remove("globe-failed");
        // The empty sea shows at once, so the page does not jump when the countries come.
        map.classList.add("is-globe", "globe-loading");
        svg.setAttribute("viewBox", "0 0 " + SIZE + " " + SIZE);
        load().then(function (loaded) {
            if (!small.matches) return; // the screen became wide during the load
            data = loaded;
            on = true;
            map.classList.remove("globe-loading");
            render();
            sync();
        }, function () {
            note.textContent = ERROR;
            // The styles hold a square box for the globe on a small screen. This gives the box back to the flat map.
            map.classList.add("globe-failed");
            showFlat();
        });
    }

    function choose() {
        if (small.matches) showGlobe();
        else showFlat();
    }
    small.addEventListener("change", choose);
    choose();

    spin.addEventListener("click", function () {
        paused = !paused;
        sync();
    });

    if ("IntersectionObserver" in window) {
        new IntersectionObserver(function (entries) {
            onScreen = entries[entries.length - 1].isIntersecting;
            sync();
        }).observe(svg);
    }

    // A country on the far side cannot show its focus ring. Turn the globe to it.
    map.addEventListener("focusin", function (event) {
        var center = on && event.target.closest && event.target.closest(".visited") && data.centers[event.target.id.replace("country-", "")];
        if (center) lookAt(center[0], center[1]);
    });

    // ---- Drag to turn.

    svg.addEventListener("pointerdown", function (event) {
        if (!on || event.button !== 0) return;
        // The point under the pointer follows it: one radius of travel is one radian.
        var perPixel = 2 / svg.getBoundingClientRect().width / RADIANS;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, perPixel: perPixel };
    });

    svg.addEventListener("pointermove", function (event) {
        if (!drag || event.pointerId !== drag.id) return;
        var dx = event.clientX - drag.x;
        var dy = event.clientY - drag.y;
        if (!drag.moved) {
            if (Math.abs(dx) < DRAG_START && Math.abs(dy) < DRAG_START) return;
            drag.moved = true;
            svg.setPointerCapture(drag.id);
            map.classList.add("is-dragging");
        }
        drag.x = event.clientX;
        drag.y = event.clientY;
        view = [view[0] - dx * drag.perPixel, Math.max(-MAX_TILT, Math.min(MAX_TILT, view[1] + dy * drag.perPixel))];
        // A pointer can move many times in one frame. One draw per frame is enough.
        if (!dragFrame) {
            dragFrame = requestAnimationFrame(function () {
                dragFrame = 0;
                if (on) render();
            });
        }
    });

    function endDrag(event) {
        if (!drag || event.pointerId !== drag.id) return;
        var moved = drag.moved;
        drag = null;
        map.classList.remove("is-dragging");
        if (!moved) return;
        // The click that ends a drag must not open a country.
        var swallow = function (click) { click.stopPropagation(); };
        svg.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(function () { svg.removeEventListener("click", swallow, true); }, 0);
    }
    svg.addEventListener("pointerup", endDrag);
    svg.addEventListener("pointercancel", endDrag);
}());
