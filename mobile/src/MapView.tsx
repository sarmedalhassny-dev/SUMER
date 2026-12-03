import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, WebViewMessageEvent } from "react-native-webview";
import { Scooter, Station, Zone } from "./types";
import { C } from "./theme";

/**
 * Leaflet map rendered in a WebView. It needs no API key on Android or iOS and
 * uses the same OpenStreetMap tiles as the website, darkened with a CSS filter to fit the app.
 */
export type MapSelection = { kind: "scooter"; code: string } | { kind: "station"; id: number } | null;

export interface MapHandle {
  centerOn: (lat: number, lng: number, zoom?: number) => void;
}

interface Props {
  mode: "scooters" | "chargers";
  scooters: Scooter[];
  stations: Station[];
  selected: MapSelection;
  me: { lat: number; lng: number } | null;
  onSelect: (s: MapSelection) => void;
  /** Service zones drawn as soft gold areas (scooter mode). */
  zones?: Zone[];
  /** Navigation route as [lat, lng] points. */
  route?: [number, number][] | null;
  /** Keep the map centred on the rider while navigating. */
  follow?: boolean;
}

const HTML = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
html,body,#m{margin:0;height:100%;background:#0c1322}
.leaflet-tile-pane{filter:invert(1) hue-rotate(200deg) brightness(.82) contrast(.92) saturate(.55)}
.leaflet-control-attribution{background:rgba(12,19,34,.7)!important;color:#8892a6!important;font-size:9px}
.leaflet-control-attribution a{color:#b9c2d3!important}
.sc{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#0c1322;border:2px solid #d4a24c;
  color:#f0c977;font:700 10px system-ui;box-shadow:0 6px 14px rgba(0,0,0,.5)}
.sc.low{border-color:#e0634f;color:#e0634f}
.sc.sel{background:#d4a24c;color:#0c1322;transform:scale(1.25)}
.st{width:40px;height:40px;border-radius:50% 50% 50% 4px;transform:rotate(-45deg);background:#0c1322;border:2px solid #7bc043;
  display:grid;place-items:center;box-shadow:0 8px 16px rgba(0,0,0,.55)}
.st span{transform:rotate(45deg);color:#7bc043;font:700 13px system-ui}
.st.empty{border-color:#e0634f}.st.empty span{color:#e0634f}
.st.sel{background:#7bc043}.st.sel span{color:#0c1322}
.me{width:16px;height:16px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 8px rgba(59,130,246,.25)}
.me.nav{width:22px;height:22px;box-shadow:0 0 0 10px rgba(59,130,246,.3),0 0 18px rgba(59,130,246,.9)}
</style></head><body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var map=L.map('m',{zoomControl:false,attributionControl:true}).setView([33.312,44.37],13);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
var zoneLayer=L.layerGroup().addTo(map),routeLayer=L.layerGroup().addTo(map),layer=L.layerGroup().addTo(map),meMarker=null,fitted={},routeKey='',zoneKey='';
function post(o){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(o))}
map.on('click',function(){post({type:'select',sel:null})});
function drawZones(d){
  var key=d.mode+':'+(d.zones||[]).length;if(key===zoneKey)return;zoneKey=key;zoneLayer.clearLayers();
  if(d.mode!=='scooters')return;
  (d.zones||[]).forEach(function(z){if(!z.geojson)return;try{L.geoJSON(JSON.parse(z.geojson),{interactive:false,
    style:{color:'#d4a24c',weight:1.5,dashArray:'6 6',fillColor:'#d4a24c',fillOpacity:.08}}).addTo(zoneLayer)}catch(e){}});
}
function drawRoute(d){
  var r=d.route||[];var key=r.length?r[0]+'|'+r[r.length-1]+'|'+r.length:'';if(key===routeKey)return;routeKey=key;routeLayer.clearLayers();
  if(!r.length)return;
  L.polyline(r,{color:'#3b82f6',weight:12,opacity:.25,interactive:false}).addTo(routeLayer);
  L.polyline(r,{color:'#5b9dff',weight:6,opacity:1,lineCap:'round',interactive:false}).addTo(routeLayer);
  var end=r[r.length-1];
  L.marker(end,{icon:L.divIcon({className:'',html:'<div class="st sel"><span>★</span></div>',iconSize:[40,40],iconAnchor:[4,40]}),interactive:false}).addTo(routeLayer);
  if(!d.follow)map.fitBounds(r,{padding:[90,60]});
}
function render(d){
  drawZones(d);drawRoute(d);
  layer.clearLayers();var pts=[];
  if(d.mode==='scooters'){d.scooters.forEach(function(s){
    var sel=d.selected&&d.selected.kind==='scooter'&&d.selected.code===s.code;
    var ic=L.divIcon({className:'',html:'<div class="sc'+(s.battery<30?' low':'')+(sel?' sel':'')+'">'+s.battery+'%</div>',iconSize:[34,34],iconAnchor:[17,17]});
    L.marker([s.lat,s.lng],{icon:ic,zIndexOffset:sel?1000:0}).on('click',function(e){L.DomEvent.stopPropagation(e);post({type:'select',sel:{kind:'scooter',code:s.code}})}).addTo(layer);
    pts.push([s.lat,s.lng]);});}
  else{d.stations.forEach(function(s){
    var sel=d.selected&&d.selected.kind==='station'&&d.selected.id===s.id;
    var ic=L.divIcon({className:'',html:'<div class="st'+(s.available<1?' empty':'')+(sel?' sel':'')+'"><span>'+s.available+'</span></div>',iconSize:[40,40],iconAnchor:[4,40]});
    L.marker([s.lat,s.lng],{icon:ic,zIndexOffset:sel?1000:0}).on('click',function(e){L.DomEvent.stopPropagation(e);post({type:'select',sel:{kind:'station',id:s.id}})}).addTo(layer);
    pts.push([s.lat,s.lng]);});}
  if(!fitted[d.mode]&&pts.length&&!(d.route&&d.route.length)){fitted[d.mode]=1;map.fitBounds(pts,{padding:[60,60],maxZoom:14});}
}
function setMe(p,nav){if(!p)return;var ic=L.divIcon({className:'',html:'<div class="me'+(nav?' nav':'')+'"></div>',iconSize:[28,28],iconAnchor:[14,14]});
  if(meMarker){meMarker.setLatLng([p.lat,p.lng]);meMarker.setIcon(ic)}else meMarker=L.marker([p.lat,p.lng],{icon:ic,interactive:false,zIndexOffset:2000}).addTo(map);
  if(nav)map.setView([p.lat,p.lng],Math.max(map.getZoom(),17),{animate:true});}
function center(lat,lng,z){map.flyTo([lat,lng],z||16,{duration:.6})}
function onMsg(e){try{var m=JSON.parse(e.data);if(m.type==='data'){render(m);setMe(m.me,m.follow)}else if(m.type==='center'){center(m.lat,m.lng,m.zoom)}}catch(err){}}
document.addEventListener('message',onMsg);window.addEventListener('message',onMsg);
post({type:'ready'});
</script></body></html>`;

// react-native-webview's class typings don't resolve under the current React types; the runtime API is unchanged.
const Web = WebView as unknown as React.ComponentType<any>;

export const MapView = forwardRef<MapHandle, Props>(function MapView(props, ref) {
  const web = useRef<WebView>(null);
  const [ready, setReady] = useState(false);
  const { mode, scooters, stations, selected, me, onSelect, zones, route, follow } = props;

  const send = useCallback((msg: object) => {
    web.current?.postMessage(JSON.stringify(msg));
  }, []);

  useImperativeHandle(ref, () => ({
    centerOn: (lat, lng, zoom) => send({ type: "center", lat, lng, zoom }),
  }), [send]);

  useEffect(() => {
    if (ready) send({ type: "data", mode, scooters, stations, selected, me, zones: zones ?? [], route: route ?? [], follow: !!follow });
  }, [ready, mode, scooters, stations, selected, me, zones, route, follow, send]);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      try {
        const m = JSON.parse(e.nativeEvent.data);
        if (m.type === "ready") setReady(true);
        else if (m.type === "select") onSelect(m.sel);
      } catch {
        /* ignore malformed messages */
      }
    },
    [onSelect]
  );

  return (
    <View style={StyleSheet.absoluteFill}>
      <Web
        ref={web}
        originWhitelist={["*"]}
        source={{ html: HTML, baseUrl: "https://sumer.local/" }}
        onMessage={onMessage}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        style={{ backgroundColor: C.night }}
        containerStyle={{ backgroundColor: C.night }}
      />
    </View>
  );
});
