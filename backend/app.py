import gradio as gr
from app.main import app as fastapi_app

with gr.Blocks(title="ProteinSight AI API") as demo:
    gr.Markdown("## ProteinSight AI Backend Running\nFastAPI REST endpoints are active at `/api/...` and Swagger docs at `/docs`.")

app = gr.mount_gradio_app(fastapi_app, demo, path="/ui")