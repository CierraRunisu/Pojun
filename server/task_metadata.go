package server

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/chu0119/pojun/db"
)

const (
	maxTaskNameRunes           = 200
	maxTaskMetadataRequestSize = 16 << 10
)

// updateTaskMetadata saves task metadata and routing configuration without
// admitting or resuming a task. Existing workers reconcile their idle generations.
func (s *Server) updateTaskMetadata(w http.ResponseWriter, r *http.Request) {
	taskID := r.PathValue("id")
	if _, ok := s.m.Task(taskID); !ok {
		writeErr(w, http.StatusNotFound, "task not found")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxTaskMetadataRequestSize)
	var request struct {
		WorkerCount         *int     `json:"worker_count"`
		WorkerLLMProfileIDs *[]int64 `json:"worker_llm_profile_ids"`
		PlannerLLMProfileID *int64   `json:"planner_llm_profile_id"`
		Name                *string  `json:"name"`
		Pinned              *bool    `json:"pinned"`
	}
	if err := decode(r, &request); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeErr(w, http.StatusRequestEntityTooLarge, "请求正文过大")
		} else {
			writeErr(w, http.StatusBadRequest, err.Error())
		}
		return
	}
	if request.Name == nil && request.Pinned == nil && request.WorkerCount == nil && request.WorkerLLMProfileIDs == nil && request.PlannerLLMProfileID == nil {
		writeErr(w, http.StatusBadRequest, "至少需要提供 name、pinned 或任务模型/Worker 配置")
		return
	}

	if request.WorkerCount != nil && (*request.WorkerCount < 0 || *request.WorkerCount > db.MaxTaskWorkerCount) {
		writeErr(w, 400, "Worker 数量必须在 0 到 50 之间")
		return
	}
	if request.WorkerLLMProfileIDs != nil {
		if err := s.m.pg.ValidateWorkerLLMProfileIDs(*request.WorkerLLMProfileIDs); err != nil {
			writeErr(w, 400, err.Error())
			return
		}
	}
	if request.PlannerLLMProfileID != nil {
		if err := s.m.pg.ValidatePlannerLLMProfileID(*request.PlannerLLMProfileID); err != nil {
			writeErr(w, 400, err.Error())
			return
		}
	}
	if request.Name != nil {
		name := strings.TrimSpace(*request.Name)
		if name == "" {
			writeErr(w, http.StatusBadRequest, "任务名称不能为空")
			return
		}
		if utf8.RuneCountInString(name) > maxTaskNameRunes {
			writeErr(w, http.StatusBadRequest, fmt.Sprintf("任务名称最多 %d 个字符", maxTaskNameRunes))
			return
		}
		request.Name = &name
	}
	s.concMu.Lock()
	defer s.concMu.Unlock()
	task, err := s.m.UpdateTaskMetadata(taskID, db.TaskPatch{Name: request.Name, Pinned: request.Pinned, WorkerCount: request.WorkerCount, WorkerLLMProfileIDs: request.WorkerLLMProfileIDs, PlannerLLMProfileID: request.PlannerLLMProfileID})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if task == nil {
		writeErr(w, http.StatusNotFound, "task not found")
		return
	}
	if request.WorkerCount != nil || request.WorkerLLMProfileIDs != nil {
		s.engine.ReconcileWorkers(task)
	}
	dto := taskDTO(task, s.resolvedTaskStatus(task))
	dto.WorkerActualCount, dto.WorkerTargetCount = s.engine.WorkerCounts(task)
	writeJSON(w, http.StatusOK, dto)
}
