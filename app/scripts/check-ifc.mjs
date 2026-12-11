// The Revit model as IFC (lib/ifc): a small IFC written the way Revit writes one, read into a model takeoff by class,
// type and level, in feet; and the same in millimetres and metres.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const I = await import("../lib/ifc.ts");

const feet = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]'),'2;1');
FILE_NAME('Jelleff test.ifc','2026-12-11T10:00:00',(''),(''),'The EXPRESS Data Manager','Exporter 23.1.0.0','');
FILE_SCHEMA(('IFC2X3'));
ENDSEC;
DATA;
#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',$,'Jelleff Rec Center',$,$,$,$,(#9),#10);
#10=IFCUNITASSIGNMENT((#12,#13,#14));
#12=IFCCONVERSIONBASEDUNIT(#20,.LENGTHUNIT.,'FOOT',#21);
#13=IFCCONVERSIONBASEDUNIT(#22,.AREAUNIT.,'SQUARE FOOT',#23);
#14=IFCCONVERSIONBASEDUNIT(#24,.VOLUMEUNIT.,'CUBIC FOOT',#25);
#30=IFCBUILDINGSTOREY('2Lq',#2,'Level 1',$,$,#40,$,'Level 1',.ELEMENT.,0.);
#31=IFCBUILDINGSTOREY('2Lr',#2,'Level 2',$,$,#41,$,'Level 2',.ELEMENT.,14.);
#100=IFCWALLSTANDARDCASE('3a',#2,'Basic Wall:Interior - 4 7/8" Partition (1-hr):301',$,'Basic Wall:Interior - 4 7/8" Partition (1-hr):12',#50,#51,'301');
#101=IFCWALLSTANDARDCASE('3b',#2,'Basic Wall:Interior - 4 7/8" Partition (1-hr):302',$,'Basic Wall:Interior - 4 7/8" Partition (1-hr):12',#52,#53,'302');
#102=IFCWALL('3c',#2,'Basic Wall:Exterior - Brick on CMU:410',$,$,#54,#55,'410');
#103=IFCDOOR('3d',#2,'Single-Flush:36" x 84":500',$,'36" x 84"',#56,#57,'101A',7.,3.);
#104=IFCDOOR('3e',#2,'Single-Flush:36" x 84":501',$,'36" x 84"',#58,#59,'102A',7.,3.);
#105=IFCWINDOW('3f',#2,'Fixed:48" x 60":600',$,'48" x 60"',#60,#61,'W1',5.,4.);
#106=IFCSLAB('3g',#2,'Floor:6" Concrete Slab:700',$,'Floor:6" Concrete Slab',#62,#63,'700',.FLOOR.);
#107=IFCCARTESIANPOINT((0.,0.,0.));
#108=IFCRAILING('3h',#2,'Railing:Guardrail - Pipe:800',$,$,#64,#65,'800',$);
#109=IFCSPACE('3i',#2,'101',$,$,#66,#67,'Caf\\X2\\00E9\\X0\\ ''Lounge''',.ELEMENT.,.INTERNAL.,$);
#110=IFCWALLTYPE('4a',#2,'Interior - 4 7/8" Partition (1-hr)',$,$,$,$,'12',$,.STANDARD.);
#111=IFCRELDEFINESBYTYPE('5a',#2,$,$,(#100,#101),#110);
#120=IFCRELCONTAINEDINSPATIALSTRUCTURE('6a',#2,$,$,(#100,#101,#103,#104,#106,#109),#30);
#121=IFCRELCONTAINEDINSPATIALSTRUCTURE('6b',#2,$,$,(#102,#105,#108),#31);
#130=IFCQUANTITYLENGTH('Length',$,$,20.);
#131=IFCQUANTITYAREA('NetSideArea',$,$,180.5);
#132=IFCQUANTITYAREA('GrossSideArea',$,$,200.);
#133=IFCQUANTITYVOLUME('NetVolume',$,$,73.);
#134=IFCELEMENTQUANTITY('7a',#2,'BaseQuantities',$,$,(#130,#131,#132,#133));
#135=IFCRELDEFINESBYPROPERTIES('8a',#2,$,$,(#100),#134);
#136=IFCQUANTITYLENGTH('Length',$,$,12.5);
#137=IFCQUANTITYAREA('NetSideArea',$,$,112.5);
#138=IFCELEMENTQUANTITY('7b',#2,'BaseQuantities',$,$,(#136,#137));
#139=IFCRELDEFINESBYPROPERTIES('8b',#2,$,$,(#101),#138);
/* Revit without base quantities: the dimensions in a property set */
#140=IFCPROPERTYSINGLEVALUE('Area',$,IFCAREAMEASURE(1200.),$);
#141=IFCPROPERTYSINGLEVALUE('Volume',$,IFCVOLUMEMEASURE(600.),$);
#142=IFCPROPERTYSINGLEVALUE('Comments',$,IFCTEXT('Slab; poured in place'),$);
#143=IFCPROPERTYSET('9a',#2,'PSet_Revit_Dimensions',$,(#140,#141,#142));
#144=IFCRELDEFINESBYPROPERTIES('8c',#2,$,$,(#106),#143);
#145=IFCQUANTITYLENGTH('Length',$,$,42.);
#146=IFCELEMENTQUANTITY('7c',#2,'BaseQuantities',$,$,(#145));
#147=IFCRELDEFINESBYPROPERTIES('8d',#2,$,$,(#108),#146);
#148=IFCPROPERTYSINGLEVALUE('Fire Rating',$,IFCLABEL('1 HR'),$);
#149=IFCPROPERTYSET('9b',#2,'Pset_WallCommon',$,(#148));
#150=IFCRELDEFINESBYPROPERTIES('8e',#2,$,$,(#100),#149);
ENDSEC;
END-ISO-10303-21;
`;

// STEP values.
assert.deepEqual(I.parseArgs("('a''b',#5,$,(1.,2.5E2),.T.,.ELEMENT.,IFCLABEL('x'),())"), ["a'b", { ref: 5 }, null, [1, 250], true, { enum: "ELEMENT" }, { type: "IFCLABEL", value: "x" }, []]);
assert.equal(I.decodeStepString("Caf\\X2\\00E9\\X0\\ \\X\\E9"), "Café é");
assert.deepEqual([...I.statements("#1=A('x;y');#2=B();")], ["#1=A('x;y')", "#2=B()"], "A semicolon inside a string doesn't end the statement");
assert.equal(I.keepsStatement("IFCCARTESIANPOINT", "#7=IFCCARTESIANPOINT((0.,0.,0.))"), false, "Geometry is passed over");
assert.equal(I.keepsStatement("IFCPROPERTYSINGLEVALUE", "#148=IFCPROPERTYSINGLEVALUE('Fire Rating',$,IFCLABEL('1 HR'),$)"), false, "Only measurements of Revit's parameters");
assert.equal(I.keepsStatement("IFCPROPERTYSINGLEVALUE", "#140=IFCPROPERTYSINGLEVALUE('Area',$,IFCAREAMEASURE(1200.),$)"), true);

const model = I.parseIfc(feet, "Jelleff test.ifc", "2026-12-11T12:00:00Z");
assert.deepEqual([model.schema, model.units, model.elements, model.withQuantities, model.levels], ["IFC2X3", "foot", 9, 4, ["Level 1", "Level 2"]]);
assert.deepEqual(model.rows.map(r => [r.group, r.type, r.level, r.count, r.length, r.area, r.volume, r.tags]), [
  ["Walls", "Basic Wall:Exterior - Brick on CMU", "Level 2", 1, null, null, null, ["410"]],
  ["Walls", "Interior - 4 7/8\" Partition (1-hr)", "Level 1", 2, 32.5, 293, 73, ["301", "302"]],
  ["Floors and slabs", "Floor:6\" Concrete Slab", "Level 1", 1, null, 1200, 600, ["700"]],
  ["Doors", "36\" x 84\"", "Level 1", 2, null, null, null, ["101A", "102A"]],
  ["Windows", "48\" x 60\"", "Level 2", 1, null, null, null, ["W1"]],
  ["Railings", "Railing:Guardrail - Pipe", "Level 2", 1, 42, null, null, ["800"]],
  ["Rooms and spaces", "101 · Café 'Lounge'", "Level 1", 1, null, null, null, []],
], "By class, type (the type object's name first, then Revit's object type) and level; net side area before gross; the slab from its dimensions");
assert.deepEqual(model.rows.map(I.pricingQuantity), [{ value: 1, unit: "EA" }, { value: 293, unit: "SF" }, { value: 1200, unit: "SF" }, { value: 2, unit: "EA" }, { value: 1, unit: "EA" }, { value: 42, unit: "LF" }, { value: 1, unit: "EA" }], "Walls and slabs by area, railings by length, doors by count");

// Drawn in millimetres, measured in square and cubic metres: all in feet.
const metric = `DATA;
#1=IFCPROJECT('p',$,'Metric',$,$,$,$,$,#10);
#10=IFCUNITASSIGNMENT((#11,#12,#13));
#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#12=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#13=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);
#20=IFCWALL('w',$,'Wall',$,'Generic - 200mm',$,$,'1');
#21=IFCQUANTITYLENGTH('Length',$,$,5000.);
#22=IFCQUANTITYAREA('NetSideArea',$,$,10.);
#23=IFCQUANTITYVOLUME('NetVolume',$,$,2.);
#24=IFCELEMENTQUANTITY('q',$,'Qto_WallBaseQuantities',$,$,(#21,#22,#23));
#25=IFCRELDEFINESBYPROPERTIES('r',$,$,$,(#20),#24);
#30=IFCFOOTING('f',$,'Footing',$,'F1 - 3x3',$,$,'F1',$);
#31=IFCQUANTITYVOLUME('NetVolume',$,$,2.7);
#32=IFCELEMENTQUANTITY('q2',$,'BaseQuantities',$,$,(#31));
#33=IFCRELDEFINESBYPROPERTIES('r2',$,$,$,(#30),#32);
ENDSEC;`;
const m = I.parseIfc(metric, "metric.ifc");
assert.equal(m.units, "millimetre");
assert.deepEqual(m.rows.map(r => [r.type, r.length, r.area, r.volume, r.level]), [["Generic - 200mm", 16.4, 107.6, 70.6, "No level"], ["F1 - 3x3", null, null, 95.3, "No level"]], "5,000 mm = 16.4 ft, 10 m² = 107.6 SF, 2 m³ = 70.6 CF");
assert.deepEqual(I.pricingQuantity(m.rows[1]), { value: 3.53, unit: "CY" }, "Footings by the cubic yard");

// Streamed a few bytes at a time, statements split across chunks: the same model.
const bytes = new TextEncoder().encode(feet);
let offset = 0;
const stream = new ReadableStream({ pull(controller) { if (offset >= bytes.length) { controller.close(); return; } controller.enqueue(bytes.slice(offset, offset + 37)); offset += 37; } });
const shares = [];
const streamed = await I.readIfcStream(stream, bytes.length, "Jelleff test.ifc", share => shares.push(share));
assert.deepEqual(streamed.rows, model.rows, "Chunk boundaries change nothing");
assert.equal(shares.at(-1), 1);

console.log("IFC model checked: STEP values and strings (escapes, quotes, semicolons), geometry and Revit's other parameters passed over, elements by class, type and level with base quantities or Revit's dimensions, feet from foot or millimetre models, priced by area, length, volume or count, and the same when streamed in small chunks.");
