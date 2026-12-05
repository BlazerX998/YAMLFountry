using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

public class ARFactoryPlacer : MonoBehaviour
{
    public ARRaycastManager raycastManager;
    public PipelineManager pipelineManager;
    public Transform factoryRoot;
    public Camera arCamera;

    private static readonly List<ARRaycastHit> hits = new List<ARRaycastHit>();
    private bool isPlaced = false;

    void Start()
    {
        if (factoryRoot != null)
        {
            factoryRoot.localScale = Vector3.one * 0.05f; // Tabletop hologram scale
            factoryRoot.gameObject.SetActive(false);
        }
    }

    void Update()
    {
        if (Input.touchCount == 0) return;

        Touch touch = Input.GetTouch(0);
        if (touch.phase != TouchPhase.Began) return;

        // 1. First tap: Anchor factory to desk
        if (!isPlaced)
        {
            if (raycastManager.Raycast(touch.position, hits, TrackableType.PlaneWithinPolygon))
            {
                Pose hitPose = hits[0].pose;
                factoryRoot.position = hitPose.position;
                factoryRoot.rotation = hitPose.rotation;
                factoryRoot.gameObject.SetActive(true);
                isPlaced = true;
            }
            return;
        }

        // 2. Subsequent taps: Tap any 3D machine to restart it
        Ray ray = arCamera.ScreenPointToRay(touch.position);
        if (Physics.Raycast(ray, out RaycastHit hit))
        {
            string objName = hit.collider.gameObject.name;
            int sep = objName.IndexOf('_');
            if (sep > 0 && pipelineManager != null)
            {
                string nodeId = objName.Substring(sep + 1);
                pipelineManager.RestartNode(nodeId);
            }
        }
    }
}