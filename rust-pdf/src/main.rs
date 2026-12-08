use axum::{
    extract::Json,
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Router,
};
use serde::Deserialize;
use serde_json::Value;
use std::io::Cursor;

// Mirrors the backend's GenerateRequest contract: the backend POSTs
// { template, payload, format } and receives raw file bytes back.

#[derive(Deserialize)]
struct TemplateDef {
    id: Option<String>,
    name: Option<String>,
    #[serde(rename = "schemaDefinition")]
    schema_definition: Option<Value>,
    #[serde(rename = "schema_definition")]
    schema_definition_snake: Option<Value>,
}

#[derive(Deserialize)]
struct GenerateRequest {
    template: Option<TemplateDef>,
    payload: Value,
    format: String,
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/generate", post(generate));

    let port = std::env::var("PORT").unwrap_or_else(|_| "8080".to_string());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}"))
        .await
        .expect("bind failed");
    println!("pdf-service listening on 0.0.0.0:{port}");
    axum::serve(listener, app).await.unwrap();
}

async fn generate(Json(req): Json<GenerateRequest>) -> Result<impl IntoResponse, (StatusCode, String)> {
    let lines = build_lines(&req.template, &req.payload, &req.format);

    let result: Result<(Vec<u8>, &'static str), String> = match req.format.as_str() {
        "PDF" => build_pdf(&lines).map(|b| (b, "application/pdf")),
        "DOCX" => build_docx(&lines)
            .map(|b| (b, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
        "PNG" => {
            let (w, h, rgba) = render_skeleton(&lines);
            encode_png(w, h, &rgba).map(|b| (b, "image/png"))
        }
        "JPEG" => {
            let (w, h, rgba) = render_skeleton(&lines);
            encode_jpeg(w, h, &rgba).map(|b| (b, "image/jpeg"))
        }
        other => {
            return Err((
                StatusCode::UNPROCESSABLE_ENTITY,
                format!("Unsupported format: {other}"),
            ))
        }
    };

    let (bytes, content_type) = result.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    Ok(([(header::CONTENT_TYPE, content_type)], bytes))
}

fn build_lines(template: &Option<TemplateDef>, payload: &Value, format: &str) -> Vec<String> {
    let mut lines = Vec::new();
    let (name, id) = template
        .as_ref()
        .map(|t| (t.name.clone().unwrap_or_else(|| "unknown".into()), t.id.clone().unwrap_or_else(|| "n/a".into())))
        .unwrap_or_else(|| ("unknown".into(), "n/a".into()));
    lines.push(format!("Template: {name} (id: {id})"));
    lines.push(format!("Requested format: {format}"));
    lines.push(String::new());
    lines.push("--- Payload ---".to_string());

    if let Some(obj) = payload.as_object() {
        for (key, value) in obj.iter().take(30) {
            let rendered = match value {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            lines.push(format!("{key}: {rendered}"));
        }
    } else {
        lines.push(payload.to_string());
    }
    lines
}

// ------------------------------- PDF ---------------------------------------
use printpdf::{BuiltinFont, Mm, PdfDocument};

fn build_pdf(lines: &[String]) -> Result<Vec<u8>, String> {
    let (doc, page, layer) = PdfDocument::new("document", Mm(210.0), Mm(297.0), "layer 1");
    let font = doc
        .add_builtin_font(BuiltinFont::Helvetica)
        .map_err(|e| e.to_string())?;

    let layer_ref = doc.get_page(page).get_layer(layer);

    let mut y = 280.0f32;
    for line in lines {
        if y < 15.0 {
            break;
        }
        layer_ref.use_text(line, 12.0, Mm(15.0), Mm(y), &font);
        y -= 6.0;
    }

    let mut buf = std::io::BufWriter::new(Vec::new());
    doc.save(&mut buf).map_err(|e| e.to_string())?;
    buf.into_inner().map_err(|e| e.to_string())
}

// ------------------------------- DOCX --------------------------------------
use docx_rs::{Docx, Paragraph, Run};

fn build_docx(lines: &[String]) -> Result<Vec<u8>, String> {
    let mut docx = Docx::new();
    for line in lines {
        docx = docx.add_paragraph(Paragraph::new().add_run(Run::new().add_text(line)));
    }
    let mut out = Cursor::new(Vec::new());
    docx.build().pack(&mut out).map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

// ------------------------------- PNG / JPEG --------------------------------
// Same "document skeleton" as the mock: header bar + one bar per line.
// Real text rasterization would need a font renderer; deliberate MVP scope.

fn render_skeleton(lines: &[String]) -> (u32, u32, Vec<u8>) {
    let width = 640u32;
    let line_height = 22u32;
    let height = 120u32.max(60 + lines.len() as u32 * line_height);

    let mut pixmap = tiny_skia::Pixmap::new(width, height).expect("pixmap");
    pixmap.fill(tiny_skia::Color::from_rgba8(255, 255, 255, 255));

    let mut paint = tiny_skia::Paint::default();
    paint.set_color_rgba8(37, 99, 235, 255);
    let header = tiny_skia::Rect::from_xywh(0.0, 0.0, width as f32, 34.0).unwrap();
    let mut pb = tiny_skia::PathBuilder::new();
    pb.push_rect(header);
    let path = pb.finish().unwrap();
    pixmap.fill_path(&path, &paint, tiny_skia::FillRule::Winding, tiny_skia::Transform::default(), None);

    paint.set_color_rgba8(75, 85, 99, 255);
    for (i, line) in lines.iter().enumerate() {
        let bar_width = ((30 + line.len() * 7) as u32).min(width - 40);
        let y = 50.0 + i as f32 * line_height as f32;
        let rect = tiny_skia::Rect::from_xywh(20.0, y, bar_width as f32, 8.0).unwrap();
        let mut pb = tiny_skia::PathBuilder::new();
        pb.push_rect(rect);
        let path = pb.finish().unwrap();
        pixmap.fill_path(&path, &paint, tiny_skia::FillRule::Winding, tiny_skia::Transform::default(), None);
    }

    (width, height, pixmap.data().to_vec())
}

fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Cursor::new(Vec::new());
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    Ok(out.into_inner())
}

fn encode_jpeg(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let mut rgb = Vec::with_capacity((width * height * 3) as usize);
    for px in rgba.chunks_exact(4) {
        rgb.extend_from_slice(&px[..3]);
    }
    let mut out = Cursor::new(Vec::new());
    let encoder = jpeg_encoder::Encoder::new(&mut out, 90);
    encoder
        .encode(&rgb, width as u16, height as u16, jpeg_encoder::ColorType::Rgb)
        .map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}
