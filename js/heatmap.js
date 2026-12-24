// Post dates are emitted by Jekyll at build time (see index.html) so this
// list, and the year range below, always match the actual published posts —
// no manual bookkeeping when a post goes out or a new year starts.
var postDates = JSON.parse(document.getElementById("heatmap-post-dates").textContent);

var counts = {};
postDates.forEach(function (ym) {
    counts[ym] = (counts[ym] || 0) + 1;
});

var yearNums = Object.keys(counts).map(function (ym) { return parseInt(ym.slice(0, 4), 10); });
var minYear = Math.min.apply(null, yearNums);
var maxYear = Math.max.apply(null, yearNums);
var years = [];
for (var y = maxYear; y >= minYear; y--) {
    years.push(String(y));
}
var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

var width = 650;
var margin = ({ top: 50, right: 50, bottom: 50, left: 50 });
var w = width - margin.left - margin.right;
var xGridSize = Math.floor(w / (1.11 * months.length))
var yGridSize = Math.floor(w / (2.5 * months.length));
var h = yGridSize * years.length + margin.top + margin.bottom;

var data = Object.keys(counts).map(function (ym) {
    return {
        "year": years.indexOf(ym.slice(0, 4)),
        "month": parseInt(ym.slice(5, 7), 10) - 1,
        "value": counts[ym],
    };
});

var dataMax = Math.max.apply(null, data.map(function (d) { return d.value; }));

function append(parent, name, attrs, text) {
    var el = document.createElementNS("http://www.w3.org/2000/svg", name);
    Object.keys(attrs).forEach(function (key) { el.setAttribute(key, attrs[key]); });
    if (text) el.textContent = text;
    return parent.appendChild(el);
}

// Colors are CSS variables, so a theme change needs no redraw.
var root = append(document.querySelector(".heatmap"), "svg", {
    "preserveAspectRatio": "xMinYMin meet",
    "viewBox": "0 0 " + w + " " + h,
});
var chart = append(root, "g", { "transform": "translate(" + margin.left + "," + margin.top + ")" });

years.forEach(function (year, i) {
    append(append(chart, "a", { "href": "#" + year }), "text", {
        "class": "year",
        "x": -10,
        "y": i * yGridSize,
        "text-decoration": "underline",
        "transform": "translate(-6," + yGridSize / 1.5 + ")",
        "font-size": "10pt",
        "style": "text-anchor: end; fill: var(--grey-color)",
    }, year);
});

months.forEach(function (month, i) {
    append(chart, "text", {
        "class": "month",
        "x": i * xGridSize,
        "y": h - margin.bottom - margin.top / 2,
        "transform": "translate(" + xGridSize / 2 + ", -6)",
        "font-size": "10pt",
        "style": "text-anchor: middle; fill: var(--grey-color)",
    }, month);
});

data.forEach(function (d) {
    // Opacity runs from 0.2 to 1 as the count goes from 0.5 to the maximum.
    var opacity = 0.2 + 0.8 * (d.value - 0.5) / (dataMax - 0.5);
    var cell = append(chart, "rect", {
        "class": "rectangle",
        "x": d.month * xGridSize,
        "y": d.year * yGridSize,
        "width": xGridSize,
        "height": yGridSize,
        "rx": 1,
        "ry": 1,
        "stroke-width": "2px",
        "style": "fill: var(--brand-color); fill-opacity: " + opacity + "; stroke: var(--background-color)",
    });
    append(cell, "title", {}, d.value === 1 ? "1 post" : d.value + " posts");
});
