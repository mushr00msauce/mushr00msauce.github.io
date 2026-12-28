/* Dark basemap for the Mushbox Leaflet maps.
   OpenFreeMap Dark — free, no API key, no request cap.
   https://openfreemap.org/  Terms: https://openfreemap.org/tos/
   Attribution required: OpenFreeMap © OpenMapTiles Data from OpenStreetMap */
(function(){
  "use strict";
  window.addMushboxDarkBasemap = function(map){
    if(!window.L || typeof L.maplibreGL !== "function"){
      console.error("Dark basemap needs MapLibre GL and the Leaflet binding.");
      return null;
    }
    return L.maplibreGL({
      style: "https://tiles.openfreemap.org/styles/dark",
      attribution: '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(map);
  };
})();
