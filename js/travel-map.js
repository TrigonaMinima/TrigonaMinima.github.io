// Raises a country and shows its name. A click on a visited country opens it
// with its state borders. The fills come from CSS, so the map still reads without
// this script. Markup: _includes/world-map.html.
(function () {
    "use strict";

    var map = document.querySelector(".travel-map");
    if (!map) return;
    var svg = map.querySelector(".world-shape");
    var copies = map.querySelectorAll("use");
    var label = map.querySelector(".map-label");
    var LABEL_GAP = 14;
    // Measured once per raise, so a pointer move does no layout work.
    var frame = { left: 0, top: 0, width: 0, labelWidth: 0, labelHeight: 0 };

    // Every country rises under the pointer. Only a visited one takes focus and opens.
    function countryAt(target) {
        return target instanceof Element ? target.closest(".travel-map .world-shape path") : null;
    }

    function visitedAt(target) {
        return target instanceof Element ? target.closest(".travel-map .visited") : null;
    }

    // x and y are page coordinates of the point that the label sits above.
    function placeLabel(x, y) {
        var half = frame.labelWidth / 2;
        // Keep the label inside the map, so a phone never scrolls sideways.
        var left = Math.min(Math.max(x - frame.left, half), frame.width - half) - half;
        var top = y - frame.top - frame.labelHeight - LABEL_GAP;
        label.style.transform = "translate(" + left + "px," + top + "px)";
    }

    function raise(country) {
        // SVG has no z-index. The copies sit last in the SVG, so they draw on top.
        copies.forEach(function (copy) { copy.setAttribute("href", "#" + country.id); });
        label.textContent = country.getAttribute("aria-label") || country.getAttribute("data-name");
        map.classList.toggle("is-todo", !country.classList.contains("visited"));
        map.classList.add("is-raised");
        // Page coordinates stay correct when the page scrolls under the pointer.
        var box = map.getBoundingClientRect();
        frame.left = box.left + window.scrollX;
        frame.top = box.top + window.scrollY;
        frame.width = box.width;
        frame.labelWidth = label.offsetWidth;
        frame.labelHeight = label.offsetHeight;
    }

    function lower() {
        map.classList.remove("is-raised");
    }

    svg.addEventListener("pointerover", function (event) {
        var country = countryAt(event.target);
        if (country) {
            raise(country);
            placeLabel(event.pageX, event.pageY);
        } else if (event.pointerType === "mouse") {
            lower();
        }
    });

    svg.addEventListener("pointermove", function (event) {
        if (countryAt(event.target)) placeLabel(event.pageX, event.pageY);
    });

    // A touch pointer leaves when the finger lifts. The name must stay after a tap.
    svg.addEventListener("pointerleave", function (event) {
        if (event.pointerType === "mouse") lower();
    });

    document.addEventListener("click", function (event) {
        if (!countryAt(event.target)) lower();
    });

    // Focus listeners go on the wrapper. Chrome makes an SVG element with a
    // focus listener a tab stop of its own.
    map.addEventListener("focusin", function (event) {
        var country = visitedAt(event.target);
        if (!country || !country.matches(":focus-visible")) return;
        raise(country);
        var box = country.getBoundingClientRect();
        placeLabel(box.left + window.scrollX + box.width / 2, box.top + window.scrollY);
    });

    map.addEventListener("focusout", lower);

    // ---- Country view: a popup with the states of one country.

    var SVG_NS = "http://www.w3.org/2000/svg";
    var HINT = "Point at a region to see its name.";
    var view = map.querySelector(".country-view");
    var dialog = map.querySelector(".country-dialog");
    var title = view.querySelector("h2");
    var note = view.querySelector(".country-note");
    var shape = view.querySelector(".country-shape");
    var files = {};   // country code -> promise of its state map
    var opener = null; // the country that the view shows, and that takes the focus back

    function load(code) {
        if (!files[code]) {
            files[code] = fetch(map.dataset.maps + code + ".json").then(function (response) {
                if (!response.ok) throw new Error("HTTP " + response.status);
                return response.json();
            });
            // A failed load must not stick. The next click tries again.
            files[code].catch(function () { delete files[code]; });
        }
        return files[code];
    }

    function draw(data, visitedStates) {
        shape.setAttribute("viewBox", "0 0 " + data.width + " " + data.height);
        shape.replaceChildren.apply(shape, data.states.map(function (state) {
            var path = document.createElementNS(SVG_NS, "path");
            path.setAttribute("d", state.d);
            path.setAttribute("data-id", state.id);
            path.setAttribute("role", "img");
            path.setAttribute("aria-label", state.name);
            if (visitedStates.indexOf(state.id) !== -1) path.setAttribute("class", "visited-state");
            return path;
        }));
        note.textContent = HINT;
    }

    // Runs on every close: the button, the backdrop and Escape.
    function closeView() {
        var country = opener;
        opener = null;
        if (country) country.focus();
    }

    function openView(country) {
        var name = country.getAttribute("aria-label");
        lower();
        opener = country;
        title.textContent = name;
        note.textContent = "Loading the map…";
        shape.replaceChildren();
        if (!dialog.open) dialog.showModal();
        load(country.id.replace("country-", "")).then(function (data) {
            // The reader can close the view, or open another country, before the file comes.
            if (opener === country) draw(data, country.dataset.states.split(" "));
        }, function () {
            if (opener === country) note.textContent = "Cannot load the map of " + name + ". Check your connection, then open it again.";
        });
    }

    svg.addEventListener("click", function (event) {
        var country = visitedAt(event.target);
        if (country) openView(country);
    });

    svg.addEventListener("keydown", function (event) {
        var country = visitedAt(event.target);
        if (!country || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault(); // Space must not scroll the page.
        openView(country);
    });

    view.querySelector(".country-close").addEventListener("click", function () { dialog.close(); });
    dialog.addEventListener("close", closeView);
    dialog.addEventListener("click", function (event) {
        if (event.target === dialog) dialog.close(); // a click on the backdrop
    });

    shape.addEventListener("pointerover", function (event) {
        var name = event.target instanceof Element && event.target.getAttribute("aria-label");
        if (name) note.textContent = name;
    });
    shape.addEventListener("pointerleave", function (event) {
        if (event.pointerType === "mouse" && shape.firstChild) note.textContent = HINT;
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") lower();
    });
}());
